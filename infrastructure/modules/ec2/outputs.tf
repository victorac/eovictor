output "eip" { value = aws_eip.app.public_ip }
output "eip_hostname" { value = aws_eip.app.public_dns }
output "instance_id" { value = aws_instance.app.id }
output "security_group_id" { value = aws_security_group.ec2.id }
output "vpc_id" { value = aws_vpc.main.id }
output "subnet_id" { value = aws_subnet.public.id }
