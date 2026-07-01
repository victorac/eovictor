module "dungeon-builder" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "dungeon-builder"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
}

output "dungeon-builder_frontend_bucket" {
  description = "Set as DUNGEON-BUILDER_FRONTEND_BUCKET in GitHub Actions variables"
  value       = module.dungeon-builder.bucket_name
}

output "dungeon-builder_cloudfront_distribution_id" {
  description = "Set as DUNGEON-BUILDER_CLOUDFRONT_DISTRIBUTION_ID in GitHub Actions variables"
  value       = module.dungeon-builder.distribution_id
}