variable "project" { type = string }
variable "env" { type = string }
variable "region" { type = string }
variable "allowed_ssh_cidr" {
  type    = string
  default = "0.0.0.0/0"
}
variable "deploy_public_key" { type = string }
variable "s3_files_bucket_arn" { type = string }
variable "repo_url" { type = string }
variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}
variable "public_subnet_cidr" {
  type    = string
  default = "10.0.1.0/24"
}
variable "instance_type" {
  type    = string
  default = "t4g.small"
}
