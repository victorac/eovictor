terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
  backend "s3" {
    bucket         = "eovictor-tfstate-242543491968"
    key            = "dev/terraform.tfstate"
    region         = "us-east-1"
    dynamodb_table = "eovictor-tfstate-lock"
    encrypt        = true
  }
}

provider "aws" {
  region = var.region
  default_tags { tags = { Project = var.project, Env = var.env, ManagedBy = "terraform" } }
}

# CloudFront ACM certs must be in us-east-1
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags { tags = { Project = var.project, Env = var.env, ManagedBy = "terraform" } }
}

locals {
  project = var.project
  env     = var.env
}

# ── Route53 hosted zone ───────────────────────────────────────────────────────

data "aws_route53_zone" "eovictor" {
  name = "eovictor.com."
}

# ── Wildcard ACM certificate ──────────────────────────────────────────────────

resource "aws_acm_certificate" "wildcard" {
  provider          = aws.us_east_1
  domain_name       = "*.eovictor.com"
  validation_method = "DNS"

  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "cert_validation" {
  provider = aws.us_east_1
  for_each = {
    for dvo in aws_acm_certificate.wildcard.domain_validation_options : dvo.domain_name => dvo
  }
  zone_id = data.aws_route53_zone.eovictor.zone_id
  name    = each.value.resource_record_name
  type    = each.value.resource_record_type
  records = [each.value.resource_record_value]
  ttl     = 60
}

resource "aws_acm_certificate_validation" "wildcard" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.wildcard.arn
  validation_record_fqdns = [for r in aws_route53_record.cert_validation : r.fqdn]
}

# ── S3: uploaded files (stonks) ───────────────────────────────────────────────

module "s3_files" {
  source  = "../modules/s3_files"
  project = local.project
  env     = local.env
}

# ── EC2 (shared — all backends run here) ──────────────────────────────────────

module "ec2" {
  source              = "../modules/ec2"
  project             = local.project
  env                 = local.env
  region              = var.region
  instance_type       = var.instance_type
  allowed_ssh_cidr    = var.allowed_ssh_cidr
  deploy_public_key   = var.deploy_public_key
  s3_files_bucket_arn = module.s3_files.bucket_arn
  repo_url            = var.repo_url
}

# ── SSM Parameter Store secrets ──────────────────────────────────────────────

module "ssm" {
  source  = "../modules/ssm"
  project = local.project
  env     = local.env
  secret_names = toset([
    "secret_key",
    "anthropic_api_key",
    "postgres_password",
    "admin_email",
    "admin_password",
    "github_pat",
  ])
}

# ── Web apps (one CloudFront + S3 + Route53 per subdomain) ───────────────────

module "stonks" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "stonks"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
  ec2_origin      = module.ec2.eip_hostname
  ec2_port        = 8000
}

module "blog" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "blog"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
}

module "games" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "games"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
  spa_routing     = false
}

module "diet" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "diet"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
  ec2_origin      = module.ec2.eip_hostname
  ec2_port        = 8001
}

# ── IAM: GitHub Actions OIDC ─────────────────────────────────────────────────

module "iam" {
  source       = "../modules/iam"
  project      = local.project
  env          = local.env
  github_repo  = var.github_repo
  deploy_branch = "main"
  cloudfront_distribution_arns = [
    module.stonks.distribution_arn,
    module.blog.distribution_arn,
    module.games.distribution_arn,
    module.diet.distribution_arn,
  ]
}
