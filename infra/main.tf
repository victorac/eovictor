terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
  backend "s3" {
    bucket         = "eovictor-tfstate-242543491968"
    key            = "prod/terraform.tfstate"
    region         = "us-east-1"
    dynamodb_table = "eovictor-tfstate-lock"
    encrypt        = true
  }
}

provider "aws" {
  region = local.region
  default_tags { tags = { Project = local.project, Env = local.env, ManagedBy = "terraform" } }
}

data "aws_caller_identity" "current" {}
