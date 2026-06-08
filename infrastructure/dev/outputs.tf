output "ec2_ip" {
  description = "EC2 Elastic IP — use as EC2_HOST in GitHub Actions secrets"
  value       = module.ec2.eip
}

output "github_deploy_role_arn" {
  description = "Set as AWS_ROLE_ARN in GitHub Actions secrets"
  value       = module.iam.github_deploy_role_arn
}

output "files_bucket" {
  value = module.s3_files.bucket_name
}
