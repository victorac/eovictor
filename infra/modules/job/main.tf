# A Fargate task. trigger = schedule adds an EventBridge schedule; on_demand
# jobs are started by the app (its deploy role or API) with ecs:RunTask.
# Event-driven triggers (S3/SQS) are a planned extension.

variable "name" { type = string }
variable "cluster_arn" { type = string }
variable "image" { type = string }
variable "command" { type = list(string) }
variable "cpu" { type = number }
variable "memory" { type = number }
variable "env" {
  type    = map(string)
  default = {}
}
variable "task_role_arn" { type = string }
variable "execution_role_arn" { type = string }
variable "log_group" { type = string }
variable "region" { type = string }
variable "subnet_ids" { type = list(string) }
variable "security_group_id" { type = string }
variable "trigger" { type = string }
variable "schedule" {
  type    = string
  default = null
}
variable "scheduler_role" {
  type        = object({ name = string, arn = string })
  description = "Shared EventBridge Scheduler role; this module grants it RunTask on this job."
}

resource "aws_ecs_task_definition" "job" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name        = "job"
    image       = var.image
    essential   = true
    command     = var.command
    environment = [for k, v in var.env : { name = k, value = v }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = var.log_group
        awslogs-region        = var.region
        awslogs-stream-prefix = var.name
      }
    }
  }])
}

resource "aws_iam_role_policy" "scheduler" {
  count = var.trigger == "schedule" ? 1 : 0
  name  = "run-${var.name}"
  role  = var.scheduler_role.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Action    = ["ecs:RunTask"]
        Resource  = ["${aws_ecs_task_definition.job.arn_without_revision}:*"]
        Condition = { ArnEquals = { "ecs:cluster" = var.cluster_arn } }
      },
      {
        Effect   = "Allow"
        Action   = ["iam:PassRole"]
        Resource = [var.execution_role_arn, var.task_role_arn]
      },
    ]
  })
}

resource "aws_scheduler_schedule" "job" {
  count                        = var.trigger == "schedule" ? 1 : 0
  name                         = var.name
  schedule_expression          = var.schedule
  schedule_expression_timezone = "UTC"
  flexible_time_window { mode = "OFF" }

  target {
    arn      = var.cluster_arn
    role_arn = var.scheduler_role.arn
    ecs_parameters {
      task_definition_arn = aws_ecs_task_definition.job.arn_without_revision
      launch_type         = "FARGATE"
      network_configuration {
        subnets          = var.subnet_ids
        security_groups  = [var.security_group_id]
        assign_public_ip = true
      }
    }
    retry_policy {
      maximum_retry_attempts       = 2
      maximum_event_age_in_seconds = 3600
    }
  }
}

output "task_definition_family" { value = aws_ecs_task_definition.job.family }
output "task_definition_arn" { value = aws_ecs_task_definition.job.arn_without_revision }
