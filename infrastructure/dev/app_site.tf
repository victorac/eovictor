module "site" {
  source          = "../modules/webapp"
  project         = local.project
  env             = local.env
  subdomain       = "site"
  zone_id         = data.aws_route53_zone.eovictor.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
  spa_routing     = false
  domain_override = "eovictor.com"
}

output "site_frontend_bucket" {
  value = module.site.bucket_name
}

output "site_cloudfront_distribution_id" {
  value = module.site.distribution_id
}
