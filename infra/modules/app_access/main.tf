# Per-app deploy access: a GitHub OIDC role limited to the app's own
# resources, and an SSM parameter with everything its deploy workflow needs.
# Workflows read /<project>/<env>/apps/<app>/config instead of GitHub variables.

variable "app" { type = string }
variable "prefix" { type = string } # e.g. eovictor-prod
variable "repo" { type = string }   # owner/name
variable "oidc_provider_arn" { type = string }
variable "config" {
  type        = any
  description = "Deploy settings published as JSON in SSM."
}
variable "site_bucket_arn" {
  type    = string
  default = null
}
variable "distribution_arn" {
  type    = string
  default = null
}
variable "ecr_repo_arns" {
  type    = list(string)
  default = []
}
variable "host_instance_arns" {
  type    = list(string)
  default = []
}
variable "sync_document_arn" { type = string }
variable "job_task_definition_arns" {
  type    = list(string)
  default = []
}
variable "cluster_arn" { type = string }
variable "pass_role_arns" {
  type    = list(string)
  default = []
}

locals {
  config_param = "/${replace(var.prefix, "-", "/")}/apps/${var.app}/config"
  owner        = split("/", var.repo)[0]
  name         = split("/", var.repo)[1]

  statements = concat(
    [{
      Effect   = "Allow"
      Action   = ["ssm:GetParameter"]
      Resource = "arn:aws:ssm:*:*:parameter${local.config_param}"
    }],
    # Each group is filtered by a condition ("for ... if") rather than a
    # "cond ? [] : [...]" conditional, which Terraform can't type-check here.
    [for s in [
      {
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:DeleteObject", "s3:ListBucket"]
        Resource = [var.site_bucket_arn, "${var.site_bucket_arn}/*"]
      },
      {
        Effect   = "Allow"
        Action   = ["cloudfront:CreateInvalidation"]
        Resource = var.distribution_arn
      },
    ] : s if var.site_bucket_arn != null],
    [for s in [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      {
        Effect = "Allow"
        Action = [
          "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer",
          "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage",
        ]
        Resource = var.ecr_repo_arns
      },
    ] : s if length(var.ecr_repo_arns) > 0],
    [for s in [
      {
        # Re-sync the hosts that run this app's services after pushing images.
        Effect   = "Allow"
        Action   = ["ssm:SendCommand"]
        Resource = concat(var.host_instance_arns, [var.sync_document_arn])
      },
      { Effect = "Allow", Action = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"], Resource = "*" },
    ] : s if length(var.host_instance_arns) > 0],
    [for s in [
      {
        # Run on-demand jobs, or trigger scheduled ones manually.
        Effect    = "Allow"
        Action    = ["ecs:RunTask"]
        Resource  = [for a in var.job_task_definition_arns : "${a}:*"]
        Condition = { ArnEquals = { "ecs:cluster" = var.cluster_arn } }
      },
      { Effect = "Allow", Action = ["ecs:DescribeTasks"], Resource = "*" },
      { Effect = "Allow", Action = ["iam:PassRole"], Resource = var.pass_role_arns },
    ] : s if length(var.job_task_definition_arns) > 0],
  )
}

resource "aws_ssm_parameter" "config" {
  name  = local.config_param
  type  = "String"
  value = jsonencode(merge(var.config, { config_parameter = local.config_param }))
}

resource "aws_iam_role" "deploy" {
  name = "${var.prefix}-${var.app}-deploy"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = var.oidc_provider_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      # main branch pushes/dispatches, and release tags (pushing a tag already
      # requires write access to the repo). GitHub sends either the classic
      # subject (repo:owner/name:...) or, for newer repos, one with immutable
      # IDs (repo:owner@<id>/name@<id>:...); accept both.
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = {
          "token.actions.githubusercontent.com:sub" = flatten([
            for ref in ["refs/heads/main", "refs/tags/*"] : [
              "repo:${var.repo}:ref:${ref}",
              "repo:${local.owner}@*/${local.name}@*:ref:${ref}",
            ]
          ])
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "deploy" {
  name   = "deploy"
  role   = aws_iam_role.deploy.id
  policy = jsonencode({ Version = "2012-10-17", Statement = local.statements })
}

output "deploy_role_arn" { value = aws_iam_role.deploy.arn }
output "config_parameter" { value = local.config_param }
