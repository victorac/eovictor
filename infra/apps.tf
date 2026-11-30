# Everything per app and per host, generated from apps.yaml.

# ── Hosts ────────────────────────────────────────────────────────────────────

locals {
  registry_url = "${data.aws_caller_identity.current.account_id}.dkr.ecr.${local.region}.amazonaws.com"

  # docker compose file per host, from the services assigned to it
  compose = {
    for host in keys(local.hosts) : host => yamlencode({
      services = {
        for key, s in local.services : s.name => {
          image       = "${local.registry_url}/${local.images[s.image_key].repo}:latest"
          restart     = "unless-stopped"
          ports       = ["${s.port}:${s.container_port}"]
          mem_limit   = s.memory
          environment = merge({ APP = s.app, AWS_REGION = local.region, AWS_DEFAULT_REGION = local.region }, s.env)
        } if s.host == host
      }
    })
  }
}

module "host" {
  source   = "./modules/container_host"
  for_each = local.hosts

  name               = "${local.prefix}-${each.key}"
  instance_type      = each.value.instance_type
  volume_gb          = each.value.volume_gb
  vpc_id             = module.network.vpc_id
  subnet_id          = module.network.public_subnet_ids[0]
  region             = local.region
  account_id         = data.aws_caller_identity.current.account_id
  compose            = local.compose[each.key]
  sync_document_name = aws_ssm_document.host_sync.name
  lake_bucket_arn    = aws_s3_bucket.lake.arn
  ecr_repo_arns = distinct([
    for s in values(local.services) : aws_ecr_repository.images[s.image_key].arn if s.host == each.key
  ])
  lake_prefixes = distinct([
    for s in values(local.services) : "${s.app}/" if s.host == each.key && local.apps[s.app].lake
  ])
}

# ── Sites ────────────────────────────────────────────────────────────────────

module "site" {
  source   = "./modules/static_site"
  for_each = { for name, a in local.apps : name => a if a.site != null }

  name            = "${local.prefix}-${each.key}"
  domain          = each.value.domain
  kind            = each.value.site.kind
  zone_id         = data.aws_route53_zone.root.zone_id
  certificate_arn = aws_acm_certificate_validation.wildcard.certificate_arn
  routes = [
    for s in values(local.services) : {
      path          = s.path
      origin_domain = module.host[s.host].public_dns
      port          = s.port
      cache         = s.cache
    } if s.app == each.key
  ]
}

# ── Jobs ─────────────────────────────────────────────────────────────────────

# Task role per app with jobs: access to the app's lake prefix only.
resource "aws_iam_role" "app_task" {
  for_each           = toset(distinct([for j in values(local.jobs) : j.app]))
  name               = "${local.prefix}-${each.key}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

resource "aws_iam_role_policy" "app_task_lake" {
  for_each = { for app in keys(aws_iam_role.app_task) : app => app if local.apps[app].lake }
  name     = "lake"
  role     = aws_iam_role.app_task[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.lake.arn}/${each.key}/*"
      },
      {
        Effect    = "Allow"
        Action    = ["s3:ListBucket"]
        Resource  = aws_s3_bucket.lake.arn
        Condition = { StringLike = { "s3:prefix" = ["${each.key}/*"] } }
      },
    ]
  })
}

module "job" {
  source   = "./modules/job"
  for_each = local.jobs

  name               = "${local.prefix}-${each.value.name}"
  cluster_arn        = aws_ecs_cluster.main.arn
  image              = "${aws_ecr_repository.images[each.value.image_key].repository_url}:latest"
  command            = each.value.command
  cpu                = each.value.cpu
  memory             = each.value.memory
  env                = merge({ APP = each.value.app }, each.value.env)
  task_role_arn      = aws_iam_role.app_task[each.value.app].arn
  execution_role_arn = aws_iam_role.task_execution.arn
  log_group          = aws_cloudwatch_log_group.jobs.name
  region             = local.region
  subnet_ids         = module.network.public_subnet_ids
  security_group_id  = aws_security_group.jobs.id
  trigger            = each.value.trigger
  schedule           = each.value.schedule
  scheduler_role     = { name = aws_iam_role.scheduler.name, arn = aws_iam_role.scheduler.arn }
}

# ── Deploy access + published config ─────────────────────────────────────────

module "app_access" {
  source   = "./modules/app_access"
  for_each = local.apps

  app               = each.key
  prefix            = local.prefix
  repo              = each.value.repo
  oidc_provider_arn = aws_iam_openid_connect_provider.github.arn
  cluster_arn       = aws_ecs_cluster.main.arn
  sync_document_arn = aws_ssm_document.host_sync.arn

  site_bucket_arn  = try(module.site[each.key].bucket_arn, null)
  distribution_arn = try(module.site[each.key].distribution_arn, null)
  ecr_repo_arns    = [for k, i in local.images : aws_ecr_repository.images[k].arn if i.app == each.key]
  host_instance_arns = distinct([
    for s in values(local.services) : module.host[s.host].instance_arn if s.app == each.key
  ])
  job_task_definition_arns = [for k, j in local.jobs : module.job[k].task_definition_arn if j.app == each.key]
  pass_role_arns = contains(keys(aws_iam_role.app_task), each.key) ? [
    aws_iam_role.task_execution.arn, aws_iam_role.app_task[each.key].arn,
  ] : []

  config = {
    app             = each.key
    region          = local.region
    domain          = each.value.domain
    site_kind       = try(each.value.site.kind, null)
    bucket          = try(module.site[each.key].bucket_name, null)
    distribution_id = try(module.site[each.key].distribution_id, null)
    registry        = local.registry_url
    images          = { for k, i in local.images : i.image => aws_ecr_repository.images[k].repository_url if i.app == each.key }
    sync = {
      document  = aws_ssm_document.host_sync.name
      instances = distinct([for s in values(local.services) : module.host[s.host].instance_id if s.app == each.key])
    }
    jobs = {
      for k, j in local.jobs : split("/", k)[1] => {
        cluster         = aws_ecs_cluster.main.name
        task_definition = module.job[k].task_definition_family
        subnets         = module.network.public_subnet_ids
        security_groups = [aws_security_group.jobs.id]
      } if j.app == each.key
    }
    lake = try(local.lake_url[each.key], null)
  }
}
