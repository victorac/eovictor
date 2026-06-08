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

output "stonks_frontend_bucket" {
  description = "Set as STONKS_FRONTEND_BUCKET in GitHub Actions variables"
  value       = module.stonks.bucket_name
}

output "stonks_cloudfront_distribution_id" {
  description = "Set as STONKS_CLOUDFRONT_DISTRIBUTION_ID in GitHub Actions variables"
  value       = module.stonks.distribution_id
}