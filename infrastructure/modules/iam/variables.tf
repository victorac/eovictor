variable "project" { type = string }
variable "env" { type = string }
variable "github_repo" { type = string }
variable "deploy_branch" { type = string }
variable "cloudfront_distribution_arns" {
  type        = list(string)
  description = "ARNs of all CloudFront distributions that CI/CD needs to invalidate"
}
