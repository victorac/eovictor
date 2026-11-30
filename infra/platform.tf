# Shared platform resources: DNS, TLS, GitHub OIDC, network, data lake, ECS.

# ── DNS + TLS ────────────────────────────────────────────────────────────────

data "aws_route53_zone" "root" {
  name = "${local.root_domain}."
}

resource "aws_acm_certificate" "wildcard" {
  domain_name               = "*.${local.root_domain}"
  subject_alternative_names = [local.root_domain]
  validation_method         = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "cert_validation" {
  for_each = {
    for dvo in aws_acm_certificate.wildcard.domain_validation_options : dvo.domain_name => dvo
  }
  zone_id         = data.aws_route53_zone.root.zone_id
  name            = each.value.resource_record_name
  type            = each.value.resource_record_type
  records         = [each.value.resource_record_value]
  ttl             = 60
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "wildcard" {
  certificate_arn         = aws_acm_certificate.wildcard.arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# ── GitHub Actions OIDC ──────────────────────────────────────────────────────

resource "aws_iam_openid_connect_provider" "github" {
  url             = "https://token.actions.githubusercontent.com"
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

# ── Network ──────────────────────────────────────────────────────────────────

module "network" {
  source = "./modules/network"
  name   = local.prefix
}

# ── Data lake: one bucket, one prefix per app ────────────────────────────────

resource "aws_s3_bucket" "lake" {
  bucket = "${local.prefix}-lake"
}

resource "aws_s3_bucket_public_access_block" "lake" {
  bucket                  = aws_s3_bucket.lake.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "lake" {
  bucket = aws_s3_bucket.lake.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# ── Containers: ECR repos, ECS cluster, shared roles ─────────────────────────

resource "aws_ecr_repository" "images" {
  for_each             = local.images
  name                 = each.value.repo
  image_tag_mutability = "MUTABLE" # :latest moves on deploy; :<git sha> tags are kept
  force_delete         = true
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "images" {
  for_each   = aws_ecr_repository.images
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 10 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_ecs_cluster" "main" {
  name = local.prefix
}

resource "aws_cloudwatch_log_group" "jobs" {
  name              = "/${local.prefix}/jobs"
  retention_in_days = 30
}

data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Lets ECS pull images and write logs for any job (task roles are per app).
resource "aws_iam_role" "task_execution" {
  name               = "${local.prefix}-task-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

resource "aws_iam_role_policy_attachment" "task_execution" {
  role       = aws_iam_role.task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Egress-only security group for jobs (public subnet + public IP, no NAT).
resource "aws_security_group" "jobs" {
  name        = "${local.prefix}-jobs"
  description = "Batch jobs: egress only"
  vpc_id      = module.network.vpc_id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${local.prefix}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

# ── Host sync: SSM command that (re)deploys a host's containers ──────────────

resource "aws_ssm_document" "host_sync" {
  name            = "${local.prefix}-host-sync"
  document_type   = "Command"
  document_format = "YAML"
  content = yamlencode({
    schemaVersion = "2.2"
    description   = "Pull this host's compose file and images, then (re)start its containers."
    parameters = {
      revision = { type = "String", default = "", description = "Changes force a re-run from State Manager." }
    }
    mainSteps = [{
      action = "aws:runShellScript"
      name   = "sync"
      inputs = { runCommand = ["/usr/local/bin/eovictor-sync"], timeoutSeconds = "900" }
    }]
  })
}
