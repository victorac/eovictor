variable "domain_override" {
  type        = string
  default     = ""
  description = "Override the computed domain. Use for apex (eovictor.com) deployments."
}

variable "subdomain" {
  type        = string
  description = "Subdomain label (e.g. 'stonks'). Full domain becomes <subdomain>.eovictor.com"
}

variable "zone_id" {
  type        = string
  description = "Route53 hosted zone ID for eovictor.com"
}

variable "certificate_arn" {
  type        = string
  description = "ACM wildcard certificate ARN (must be in us-east-1)"
}

variable "project" {
  type    = string
  default = "eovictor"
}

variable "env" {
  type    = string
  default = "dev"
}

variable "ec2_origin" {
  type        = string
  default     = ""
  description = "EC2 public IP or hostname. If set, adds /api/* behavior pointing to this origin."
}

variable "ec2_port" {
  type        = number
  default     = 8000
  description = "Port the EC2 backend listens on"
}

variable "price_class" {
  type    = string
  default = "PriceClass_100"
}

variable "spa_routing" {
  type        = bool
  default     = true
  description = "Return index.html for 403/404 (needed for React/Astro client-side routing)"
}
