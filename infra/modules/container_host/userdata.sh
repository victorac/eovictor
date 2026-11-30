#!/bin/bash
# Bootstrap a container host: Docker + AWS CLI + the eovictor-sync script.
# Nothing app-specific lives here; apps are defined in apps.yaml.
set -euxo pipefail

apt-get update -y
apt-get install -y ca-certificates curl gnupg unzip unattended-upgrades

# AWS CLI v2 from the official installer. (The snap package writes nothing when
# stdout is redirected to a file under SSM, which broke the sync script.)
# The SSM agent itself ships with Ubuntu's AMI as a snap.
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
  > /etc/apt/sources.list.d/docker.list
apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
systemctl enable --now docker

# Rotate container logs
cat > /etc/docker/daemon.json <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
EOF
systemctl restart docker

cat > /usr/local/bin/eovictor-sync <<'EOF'
#!/bin/bash
# Pull this host's compose file and images, then (re)start the containers.
# A service whose image is not pushed yet is skipped, not fatal.
set -euo pipefail
REGISTRY="${account_id}.dkr.ecr.${region}.amazonaws.com"
DIR=/opt/eovictor
mkdir -p "$DIR" && cd "$DIR"

aws ecr get-login-password --region ${region} | docker login --username AWS --password-stdin "$REGISTRY"
aws ssm get-parameter --region ${region} --name "${compose_param}" --query Parameter.Value --output text > compose.yml.new
mv compose.yml.new compose.yml

ok=()
for svc in $(docker compose -p eovictor -f compose.yml config --services); do
  if docker compose -p eovictor -f compose.yml pull --quiet "$svc"; then
    ok+=("$svc")
  else
    echo "skipping $svc: image not available"
  fi
done

if [ $${#ok[@]} -gt 0 ]; then
  docker compose -p eovictor -f compose.yml up -d --remove-orphans "$${ok[@]}"
fi
docker image prune -f
docker compose -p eovictor -f compose.yml ps
EOF
chmod +x /usr/local/bin/eovictor-sync

cat > /etc/systemd/system/eovictor-sync.service <<'EOF'
[Unit]
Description=Start eovictor app containers
After=docker.service network-online.target snap.amazon-ssm-agent.amazon-ssm-agent.service
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/eovictor-sync

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable eovictor-sync.service
systemctl start eovictor-sync.service || true
