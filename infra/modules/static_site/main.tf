# A static front end (S3 + CloudFront + DNS), optionally routing URL paths to
# backend services on container hosts.
#
# Path rewriting is done by a CloudFront Function on the S3 behaviour only, so
# API responses (including 404s) are never rewritten.

variable "name" { type = string }   # resource name, e.g. eovictor-prod-demos
variable "domain" { type = string } # e.g. demos.eovictor.com
variable "zone_id" { type = string }
variable "certificate_arn" { type = string }
variable "kind" {
  type        = string
  description = "static: /path/ -> /path/index.html. spa: paths without a file extension -> /index.html."
}
variable "routes" {
  type = list(object({
    path          = string
    origin_domain = string
    port          = number
    cache         = bool
  }))
  default = []
}
variable "price_class" {
  type    = string
  default = "PriceClass_100"
}

locals {
  origins = { for r in var.routes : "${r.origin_domain}:${r.port}" => r }
}

resource "aws_s3_bucket" "site" {
  bucket        = var.name
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "site" {
  bucket = aws_s3_bucket.site.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "${var.name}-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_function" "rewrite" {
  name    = "${var.name}-rewrite"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-JS
    function handler(event) {
      var req = event.request;
      var uri = req.uri;
      var last = uri.substring(uri.lastIndexOf('/') + 1);
      var hasExt = last.indexOf('.') !== -1;
      %{if var.kind == "spa"~}
      if (!hasExt) req.uri = '/index.html';
      %{else~}
      if (uri.endsWith('/')) req.uri = uri + 'index.html';
      else if (!hasExt) req.uri = uri + '/index.html';
      %{endif~}
      return req;
    }
  JS
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  price_class         = var.price_class
  aliases             = [var.domain]
  comment             = var.domain

  origin {
    origin_id                = "s3"
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  dynamic "origin" {
    for_each = local.origins
    content {
      origin_id   = origin.key
      domain_name = origin.value.origin_domain
      custom_origin_config {
        http_port              = origin.value.port
        https_port             = 443
        origin_protocol_policy = "http-only"
        origin_ssl_protocols   = ["TLSv1.2"]
      }
    }
  }

  dynamic "ordered_cache_behavior" {
    for_each = var.routes
    content {
      path_pattern           = ordered_cache_behavior.value.path
      target_origin_id       = "${ordered_cache_behavior.value.origin_domain}:${ordered_cache_behavior.value.port}"
      viewer_protocol_policy = "redirect-to-https"
      allowed_methods        = ["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]
      cached_methods         = ["GET", "HEAD"]
      compress               = true
      cache_policy_id = (ordered_cache_behavior.value.cache
        ? "4cc15a8a-d715-48a4-82b8-cc0b614638fe"                        # UseOriginCacheControlHeaders-QueryStrings
      : "4135ea2d-6df8-44a3-9df3-4b5a84be39ad")                         # CachingDisabled
      origin_request_policy_id = "b689b0a8-53d0-40ab-baf2-68738e2966ac" # AllViewerExceptHostHeader
    }
  }

  default_cache_behavior {
    target_origin_id         = "s3"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = true
    cache_policy_id          = "658327ea-f89d-4fab-a63d-7e88639e58f6" # CachingOptimized
    origin_request_policy_id = "88a5eaf4-2fd4-4709-b370-b4c650ea3fcf" # CORS-S3Origin

    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.rewrite.arn
    }
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }

  viewer_certificate {
    acm_certificate_arn      = var.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:GetObject"
        Resource  = "${aws_s3_bucket.site.arn}/*"
        Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn } }
      },
      {
        # Without ListBucket, missing keys return 403 instead of 404.
        Effect    = "Allow"
        Principal = { Service = "cloudfront.amazonaws.com" }
        Action    = "s3:ListBucket"
        Resource  = aws_s3_bucket.site.arn
        Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn } }
      },
    ]
  })
}

resource "aws_route53_record" "site" {
  for_each        = toset(["A", "AAAA"])
  zone_id         = var.zone_id
  name            = var.domain
  type            = each.key
  allow_overwrite = true
  alias {
    name                   = aws_cloudfront_distribution.site.domain_name
    zone_id                = aws_cloudfront_distribution.site.hosted_zone_id
    evaluate_target_health = false
  }
}

output "bucket_name" { value = aws_s3_bucket.site.bucket }
output "bucket_arn" { value = aws_s3_bucket.site.arn }
output "distribution_id" { value = aws_cloudfront_distribution.site.id }
output "distribution_arn" { value = aws_cloudfront_distribution.site.arn }
