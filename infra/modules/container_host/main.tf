# An EC2 instance that runs app containers with docker compose.
#
# The compose file is rendered by Terraform from apps.yaml and stored in SSM.
# /usr/local/bin/eovictor-sync pulls it plus the images and (re)starts the
# containers. It runs at boot, whenever the compose file changes (SSM State
# Manager association), and on every app deploy (SSM Run Command from CI).
# No SSH: access is through SSM Session Manager.

variable "name" { type = string }
variable "instance_type" { type = string }
variable "volume_gb" { type = number }
variable "vpc_id" { type = string }
variable "subnet_id" { type = string }
variable "region" { type = string }
variable "account_id" { type = string }
variable "compose" { type = string }
variable "sync_document_name" { type = string }
variable "ecr_repo_arns" {
  type    = list(string)
  default = []
}
variable "lake_bucket_arn" { type = string }
variable "lake_prefixes" {
  type        = list(string)
  default     = []
  description = "Lake prefixes (e.g. demos/) the host's containers may read and write."
}
variable "port_range" {
  type    = object({ from = number, to = number })
  default = { from = 8000, to = 8099 }
}

locals {
  compose_param = "/${replace(var.name, "-", "/")}/compose"
}

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*"]
  }
}

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

resource "aws_security_group" "host" {
  name        = var.name
  description = "Container host: app ports from CloudFront only"
  vpc_id      = var.vpc_id

  # One rule: the CloudFront prefix list counts as ~55 of the 60 rules allowed.
  ingress {
    description     = "CloudFront to app containers"
    from_port       = var.port_range.from
    to_port         = var.port_range.to
    protocol        = "tcp"
    prefix_list_ids = [data.aws_ec2_managed_prefix_list.cloudfront.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_iam_role" "host" {
  name = var.name
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy_attachment" "ssm_core" {
  role       = aws_iam_role.host.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "host" {
  name = "host-access"
  role = aws_iam_role.host.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
        {
          Effect   = "Allow"
          Action   = ["ssm:GetParameter"]
          Resource = "arn:aws:ssm:${var.region}:${var.account_id}:parameter${local.compose_param}"
        },
      ],
      [for s in [{
        Effect   = "Allow"
        Action   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"]
        Resource = var.ecr_repo_arns
      }] : s if length(var.ecr_repo_arns) > 0],
      [for s in [
        {
          Effect   = "Allow"
          Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
          Resource = [for p in var.lake_prefixes : "${var.lake_bucket_arn}/${p}*"]
        },
        {
          Effect    = "Allow"
          Action    = ["s3:ListBucket"]
          Resource  = var.lake_bucket_arn
          Condition = { StringLike = { "s3:prefix" = [for p in var.lake_prefixes : "${p}*"] } }
        },
      ] : s if length(var.lake_prefixes) > 0],
    )
  })
}

resource "aws_iam_instance_profile" "host" {
  name = var.name
  role = aws_iam_role.host.name
}

resource "aws_ssm_parameter" "compose" {
  name  = local.compose_param
  type  = "String"
  tier  = "Intelligent-Tiering" # > 4 KB moves to Advanced automatically
  value = var.compose
}

resource "aws_instance" "host" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  subnet_id              = var.subnet_id
  vpc_security_group_ids = [aws_security_group.host.id]
  iam_instance_profile   = aws_iam_instance_profile.host.name

  root_block_device {
    volume_size = var.volume_gb
    volume_type = "gp3"
    encrypted   = true
  }

  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 2 # containers can reach IMDS for the instance role
  }

  user_data = templatefile("${path.module}/userdata.sh", {
    region        = var.region
    account_id    = var.account_id
    compose_param = local.compose_param
  })

  # A newer Ubuntu AMI or edited user data must not silently replace the host.
  # To rebuild it on purpose: just replace-host <name>
  lifecycle {
    ignore_changes = [ami, user_data]
  }

  tags = { Name = var.name }
}

resource "aws_eip" "host" {
  instance = aws_instance.host.id
  domain   = "vpc"
  tags     = { Name = var.name }
}

# Re-sync whenever the compose file changes.
resource "aws_ssm_association" "sync" {
  name             = var.sync_document_name
  association_name = "${var.name}-sync"
  parameters       = { revision = md5(var.compose) }
  targets {
    key    = "InstanceIds"
    values = [aws_instance.host.id]
  }
}

output "instance_id" { value = aws_instance.host.id }
output "instance_arn" { value = aws_instance.host.arn }
output "public_dns" { value = aws_eip.host.public_dns }
output "role_name" { value = aws_iam_role.host.name }
