variable "project" {
  type    = string
  default = "eovictor"
}

variable "env" {
  type    = string
  default = "dev"
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "instance_type" {
  type    = string
  default = "t4g.small"
}

variable "allowed_ssh_cidr" {
  type        = string
  description = "CIDR allowed to SSH. Defaults to open (key-based auth is the real guard)."
  default     = "0.0.0.0/0"
}

variable "deploy_public_key" {
  type        = string
  description = "ED25519 public key for SSH deploy"
}

variable "repo_url" {
  type        = string
  description = "GitHub repo HTTPS URL to clone on EC2 (e.g. https://github.com/vcampos/eovictor)"
}

variable "github_repo" {
  type        = string
  description = "org/repo for OIDC trust (e.g. vcampos/eovictor)"
}
