module "manage-my-dungeon" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "manage-my-dungeon"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
}

output "manage-my-dungeon_frontend_bucket" {
  description = "Set as MANAGE-MY-DUNGEON_FRONTEND_BUCKET in GitHub Actions variables"
  value       = module.manage-my-dungeon.bucket_name
}

output "manage-my-dungeon_cloudfront_distribution_id" {
  description = "Set as MANAGE-MY-DUNGEON_CLOUDFRONT_DISTRIBUTION_ID in GitHub Actions variables"
  value       = module.manage-my-dungeon.distribution_id
}