#!/bin/bash
set -euxo pipefail

# Install packages
apt-get update -y
apt-get install -y ca-certificates curl gnupg git unzip unattended-upgrades

# AWS CLI v2 (ARM64 for t4g)
curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip" -o /tmp/awscliv2.zip
unzip -q /tmp/awscliv2.zip -d /tmp
/tmp/aws/install --update
rm -rf /tmp/awscliv2.zip /tmp/aws

# Docker + Compose plugin
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | tee /etc/apt/sources.list.d/docker.list > /dev/null

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

systemctl enable docker
systemctl start docker
usermod -aG docker ubuntu

# Add deploy key to authorized_keys for CI/CD SSH
mkdir -p /home/ubuntu/.ssh
echo "${deploy_public_key}" >> /home/ubuntu/.ssh/authorized_keys
chmod 700 /home/ubuntu/.ssh
chmod 600 /home/ubuntu/.ssh/authorized_keys
chown -R ubuntu:ubuntu /home/ubuntu/.ssh

# Fetch secrets from SSM
aws ssm get-parameter --name "/${project}/${env}/github_pat"       --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/github_pat
aws ssm get-parameter --name "/${project}/${env}/secret_key"       --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/secret_key
aws ssm get-parameter --name "/${project}/${env}/anthropic_api_key" --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/anthropic_key
aws ssm get-parameter --name "/${project}/${env}/postgres_password" --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/pg_password
aws ssm get-parameter --name "/${project}/${env}/admin_email"      --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/admin_email    2>/dev/null || echo "" > /tmp/admin_email
aws ssm get-parameter --name "/${project}/${env}/admin_password"   --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/admin_password 2>/dev/null || echo "" > /tmp/admin_password
aws ssm get-parameter --name "/${project}/${env}/sentry_dsn"       --with-decryption --query Parameter.Value --output text --region ${region} > /tmp/sentry_dsn       2>/dev/null || echo "" > /tmp/sentry_dsn

# Configure git credentials
sudo -u ubuntu git config --global credential.helper store
echo "https://x-access-token:$(cat /tmp/github_pat)@github.com" > /home/ubuntu/.git-credentials
chmod 600 /home/ubuntu/.git-credentials
chown ubuntu:ubuntu /home/ubuntu/.git-credentials

export HOME=/root
git config --global credential.helper store
echo "https://x-access-token:$(cat /tmp/github_pat)@github.com" > /root/.git-credentials
chmod 600 /root/.git-credentials

# Clone the monorepo
git clone ${repo_url} /opt/eovictor
chown -R ubuntu:ubuntu /opt/eovictor

# Write stonks .env
cat > /opt/eovictor/stonks/.env << EOF
SECRET_KEY=$(cat /tmp/secret_key)
ANTHROPIC_API_KEY=$(cat /tmp/anthropic_key)
POSTGRES_PASSWORD=$(cat /tmp/pg_password)
ADMIN_EMAIL=$(cat /tmp/admin_email)
ADMIN_PASSWORD=$(cat /tmp/admin_password)
AWS_REGION=${region}
S3_FILES_BUCKET=${project}-${env}-files
COOKIE_SECURE=true
COOKIE_SAMESITE=strict
ENVIRONMENT=production
SENTRY_DSN=$(cat /tmp/sentry_dsn)
EOF

rm /tmp/secret_key /tmp/anthropic_key /tmp/pg_password /tmp/admin_email /tmp/admin_password /tmp/github_pat /tmp/sentry_dsn

# Start stonks (postgres shared across all apps that need it)
cd /opt/eovictor/stonks
docker compose up -d backend postgres

echo "Bootstrap complete"
