output "ec2_ip" {
  description = "EC2 Elastic IP — use as EC2_HOST in GitHub Actions secrets"
  value       = module.ec2.eip
}

output "github_deploy_role_arn" {
  description = "Set as AWS_ROLE_ARN in GitHub Actions secrets"
  value       = module.iam.github_deploy_role_arn
}

output "stonks_frontend_bucket" {
  description = "Set as STONKS_FRONTEND_BUCKET in GitHub Actions variables"
  value       = module.stonks.bucket_name
}

output "stonks_cloudfront_distribution_id" {
  description = "Set as STONKS_CLOUDFRONT_DISTRIBUTION_ID in GitHub Actions variables"
  value       = module.stonks.distribution_id
}

output "blog_frontend_bucket" {
  description = "Set as BLOG_BUCKET in GitHub Actions variables"
  value       = module.blog.bucket_name
}

output "blog_cloudfront_distribution_id" {
  description = "Set as BLOG_CF_ID in GitHub Actions variables"
  value       = module.blog.distribution_id
}

output "games_frontend_bucket" {
  description = "Set as GAMES_BUCKET in GitHub Actions variables"
  value       = module.games.bucket_name
}

output "games_cloudfront_distribution_id" {
  description = "Set as GAMES_CF_ID in GitHub Actions variables"
  value       = module.games.distribution_id
}

output "diet_frontend_bucket" {
  description = "Set as DIET_FRONTEND_BUCKET in GitHub Actions variables"
  value       = module.diet.bucket_name
}

output "diet_cloudfront_distribution_id" {
  description = "Set as DIET_CLOUDFRONT_DISTRIBUTION_ID in GitHub Actions variables"
  value       = module.diet.distribution_id
}

output "files_bucket" {
  value = module.s3_files.bucket_name
}
