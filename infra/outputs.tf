output "account_id" {
  description = "Deploy workflows assume arn:aws:iam::<account_id>:role/eovictor-prod-<app>-deploy"
  value       = data.aws_caller_identity.current.account_id
}

output "apps" {
  description = "Per-app summary"
  value = {
    for name, a in local.apps : name => {
      url              = "https://${a.domain}"
      deploy_role_arn  = module.app_access[name].deploy_role_arn
      config_parameter = module.app_access[name].config_parameter
      repo             = a.repo
    }
  }
}

output "hosts" {
  value = { for name, h in module.host : name => { instance_id = h.instance_id, public_dns = h.public_dns } }
}

output "lake_bucket" { value = aws_s3_bucket.lake.bucket }
