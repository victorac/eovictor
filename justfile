# eovictor platform tasks. Run `just` to list them.
#
# Infra changes always go plan -> review -> apply: `just apply` only applies
# the plan file written by the last `just plan`.

set dotenv-load := false

export AWS_PROFILE := env("AWS_PROFILE", "victor")
export AWS_REGION := "us-east-1"

infra := "infra"
planfile := ".tfplan"

# List recipes
default:
    @just --list --unsorted

# ── Infrastructure ───────────────────────────────────────────────────────────

# terraform init (run once, or after adding providers/modules)
init:
    terraform -chdir={{infra}} init

# Format and validate Terraform + lint workflows
check:
    terraform -chdir={{infra}} fmt -recursive
    terraform -chdir={{infra}} validate
    actionlint

# Plan changes from apps.yaml/infra and save the plan for `just apply`
plan *args:
    terraform -chdir={{infra}} plan -out={{planfile}} {{args}}

# Apply the plan saved by the last `just plan` (nothing else)
apply:
    @test -f {{infra}}/{{planfile}} || { echo "No saved plan: run 'just plan' first."; exit 1; }
    terraform -chdir={{infra}} apply {{planfile}}
    @rm -f {{infra}}/{{planfile}}

# Plan a deliberate rebuild of a host (new AMI / bootstrap); review, then `just apply`
replace-host host="shared":
    terraform -chdir={{infra}} plan -out={{planfile}} -replace='module.host["{{host}}"].aws_instance.host'

# Terraform outputs (per-app URLs, deploy roles, hosts)
outputs:
    terraform -chdir={{infra}} output

# ── Apps ─────────────────────────────────────────────────────────────────────

# List apps from apps.yaml with their URL and HTTP status
status:
    #!/usr/bin/env bash
    set -euo pipefail
    yq -r '.apps | to_entries[] | .key + " " + (.value.domain // (.key + ".eovictor.com"))' apps.yaml |
    while read -r app domain; do
      code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "https://$domain/" || echo "---")
      printf '%-20s %-38s %s\n' "$app" "https://$domain" "$code"
    done

# Print an app's deploy config (what its workflows read from SSM)
config app:
    @aws ssm get-parameter --name /eovictor/prod/apps/{{app}}/config --query Parameter.Value --output text | jq .

# Scaffold a new app: prints the apps.yaml entry and the caller workflow
new-app app repo kind="static":
    #!/usr/bin/env bash
    set -euo pipefail
    if yq -e '.apps | has("{{app}}")' apps.yaml >/dev/null; then echo "{{app}} already exists in apps.yaml"; exit 1; fi
    # Append as text (yq -i would reformat the whole file); `apps` is the last key.
    printf '\n  %s:\n    repo: %s\n    site: { kind: %s }\n' "{{app}}" "{{repo}}" "{{kind}}" >> apps.yaml
    yq -e '.apps."{{app}}".repo == "{{repo}}"' apps.yaml >/dev/null
    echo "Added {{app}} to apps.yaml. Next: just plan && just apply"
    echo
    echo "Then add .github/workflows/deploy.yml to {{repo}}:"
    cat <<'EOF'
    name: deploy
    on:
      push: { branches: [main] }
      workflow_dispatch:
    jobs:
      site:
        uses: victorac/eovictor/.github/workflows/deploy-static.yml@main
        with: { app: {{app}}, build: npm ci && npm run build, dist: dist, node-version: "22" }
        permissions: { id-token: write, contents: read }
    EOF

# Start one of an app's jobs on Fargate (doesn't wait)
run-job app job:
    #!/usr/bin/env bash
    set -euo pipefail
    job=$(aws ssm get-parameter --name /eovictor/prod/apps/{{app}}/config --query Parameter.Value --output text | jq -c '.jobs["{{job}}"]')
    [ "$job" != null ] || { echo "No job {{job}} for {{app}}"; exit 1; }
    net=$(jq -c '{awsvpcConfiguration: {subnets: .subnets, securityGroups: .security_groups, assignPublicIp: "ENABLED"}}' <<<"$job")
    aws ecs run-task --cluster "$(jq -r .cluster <<<"$job")" --task-definition "$(jq -r .task_definition <<<"$job")" \
      --launch-type FARGATE --network-configuration "$net" --started-by just --query 'tasks[0].taskArn' --output text

# Tail a job's logs
job-logs app job:
    aws logs tail /eovictor-prod/jobs --follow --log-stream-name-prefix eovictor-prod-{{app}}-{{job}}

# ── Hosts ────────────────────────────────────────────────────────────────────

[private]
host-id host:
    @terraform -chdir={{infra}} output -json hosts | jq -r '.["{{host}}"].instance_id'

# Re-pull images and restart a host's containers
sync host="shared":
    #!/usr/bin/env bash
    set -euo pipefail
    id=$(just host-id {{host}})
    cmd=$(aws ssm send-command --document-name eovictor-prod-host-sync --instance-ids "$id" --query Command.CommandId --output text)
    aws ssm wait command-executed --command-id "$cmd" --instance-id "$id" || true
    aws ssm get-command-invocation --command-id "$cmd" --instance-id "$id" --query '[Status,StandardOutputContent]' --output text

# Run a shell command on a host, e.g. just exec shared "docker ps"
exec host cmd:
    #!/usr/bin/env bash
    set -euo pipefail
    id=$(just host-id {{host}})
    cmd=$(aws ssm send-command --document-name AWS-RunShellScript --instance-ids "$id" \
          --parameters "$(jq -nc --arg c '{{cmd}}' '{commands: [$c]}')" --query Command.CommandId --output text)
    aws ssm wait command-executed --command-id "$cmd" --instance-id "$id" || true
    aws ssm get-command-invocation --command-id "$cmd" --instance-id "$id" --query '[StandardOutputContent,StandardErrorContent]' --output text

# Containers running on a host
ps host="shared":
    @just exec {{host}} "docker compose -p eovictor -f /opt/eovictor/compose.yml ps"

# Last log lines of a service container, e.g. just logs demos-sim
logs service host="shared" lines="100":
    @just exec {{host}} "docker logs --tail {{lines}} {{service}} 2>&1 || docker logs --tail {{lines}} eovictor-{{service}}-1 2>&1"

# Interactive shell on a host (needs the Session Manager plugin)
shell host="shared":
    aws ssm start-session --target "$(just host-id {{host}})"
