# ── IAM: GitHub Actions OIDC ─────────────────────────────────────────────────

module "iam" {
  source        = "../modules/iam"
  project       = local.project
  env           = local.env
  github_repo   = var.github_repo
  deploy_branch = "main"
  cloudfront_distribution_arns = [
    module.stonks.distribution_arn,
    module.site.distribution_arn,
    module.dungeon-builder.distribution_arn,
    module.manage-my-dungeon.distribution_arn,
    module.forest-fire.distribution_arn,
  ]
}