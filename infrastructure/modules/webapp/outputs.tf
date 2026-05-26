output "bucket_name" { value = aws_s3_bucket.app.bucket }
output "bucket_arn" { value = aws_s3_bucket.app.arn }
output "distribution_id" { value = aws_cloudfront_distribution.app.id }
output "distribution_arn" { value = aws_cloudfront_distribution.app.arn }
output "domain_name" { value = aws_cloudfront_distribution.app.domain_name }
