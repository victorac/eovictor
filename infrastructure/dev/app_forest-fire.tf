module "forest-fire" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "forest-fire"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
}

output "forest-fire_frontend_bucket" {
  description = "Set as FOREST-FIRE_FRONTEND_BUCKET in GitHub Actions variables"
  value       = module.forest-fire.bucket_name
}

output "forest-fire_cloudfront_distribution_id" {
  description = "Set as FOREST-FIRE_CLOUDFRONT_DISTRIBUTION_ID in GitHub Actions variables"
  value       = module.forest-fire.distribution_id
}