resource "aws_ssm_parameter" "secrets" {
  for_each = var.secret_names

  name  = "/${var.project}/${var.env}/${each.key}"
  type  = "SecureString"
  value = "PLACEHOLDER-inject-manually"

  lifecycle {
    ignore_changes = [value] # Values are set manually, not via Terraform
  }

  tags = { Env = var.env }
}
