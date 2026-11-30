# Reads ../apps.yaml and normalises it into the shapes the modules need.

locals {
  project     = "eovictor"
  env         = "prod"
  region      = "us-east-1"
  root_domain = "eovictor.com"
  prefix      = "${local.project}-${local.env}" # resource name prefix

  registry = yamldecode(file("${path.root}/../apps.yaml"))

  hosts = {
    for name, h in local.registry.hosts : name => {
      instance_type = try(h.instance_type, "t4g.small")
      volume_gb     = try(h.volume_gb, 30)
    }
  }

  apps = {
    for name, a in local.registry.apps : name => {
      repo     = a.repo
      domain   = try(a.domain, "${name}.${local.root_domain}")
      site     = try(a.site, null)
      lake     = try(a.lake, false)
      auth     = try(a.auth, false)
      images   = try(a.images, [])
      services = try(a.services, {})
      jobs     = try(a.jobs, {})
    }
  }

  lake_url = { for name, a in local.apps : name => "s3://${aws_s3_bucket.lake.bucket}/${name}/" if a.lake }

  # One entry per container image: "<app>/<image>" -> ECR repo name "<app>-<image>"
  images = merge([
    for app, a in local.apps : { for img in a.images : "${app}/${img}" => { app = app, image = img, repo = "${app}-${img}" } }
  ]...)

  # One entry per always-on service: "<app>/<service>"
  services = merge([
    for app, a in local.apps : {
      for svc, s in a.services : "${app}/${svc}" => {
        app            = app
        name           = "${app}-${svc}"
        image_key      = "${app}/${s.image}"
        host           = s.host
        port           = s.port
        container_port = try(s.container_port, 8000)
        path           = s.path
        memory         = try(s.memory, "512m")
        cache          = try(s.cache, false)
        env            = { for k, v in try(s.env, {}) : k => replace(tostring(v), "{lake}", try(local.lake_url[app], "")) }
      }
    }
  ]...)

  # One entry per job: "<app>/<job>"
  jobs = merge([
    for app, a in local.apps : {
      for job, j in a.jobs : "${app}/${job}" => {
        app       = app
        name      = "${app}-${job}"
        image_key = "${app}/${j.image}"
        command   = j.command
        cpu       = try(j.cpu, 1024)
        memory    = try(j.memory, 2048)
        trigger   = try(j.trigger, "on_demand")
        schedule  = try(j.schedule, null)
        env       = { for k, v in try(j.env, {}) : k => replace(tostring(v), "{lake}", try(local.lake_url[app], "")) }
      }
    }
  ]...)
}

# Fail the plan early on registry mistakes.
resource "terraform_data" "registry_checks" {
  lifecycle {
    precondition {
      condition     = alltrue([for s in values(local.services) : contains(keys(local.hosts), s.host)])
      error_message = "apps.yaml: every service must name a host defined under hosts."
    }
    precondition {
      condition = alltrue([
        for h in keys(local.hosts) : length([for s in values(local.services) : s.port if s.host == h]) ==
        length(distinct([for s in values(local.services) : s.port if s.host == h]))
      ])
      error_message = "apps.yaml: service ports must be unique per host."
    }
    precondition {
      condition     = alltrue([for s in values(local.services) : s.port >= 8000 && s.port <= 8099])
      error_message = "apps.yaml: service ports must be between 8000 and 8099."
    }
    precondition {
      condition     = alltrue([for k in concat([for s in values(local.services) : s.image_key], [for j in values(local.jobs) : j.image_key]) : contains(keys(local.images), k)])
      error_message = "apps.yaml: services and jobs must use an image listed in their app's images."
    }
    precondition {
      condition     = alltrue([for j in values(local.jobs) : contains(["schedule", "on_demand"], j.trigger) && (j.trigger != "schedule" || j.schedule != null)])
      error_message = "apps.yaml: job trigger must be schedule (with a schedule) or on_demand. (event triggers are not implemented yet.)"
    }
    precondition {
      condition     = alltrue([for a in values(local.apps) : !a.auth])
      error_message = "apps.yaml: auth is reserved for future use and must be false."
    }
    precondition {
      condition     = alltrue([for a in values(local.apps) : a.site == null || contains(["static", "spa"], try(a.site.kind, ""))])
      error_message = "apps.yaml: site.kind must be static or spa."
    }
    precondition {
      condition     = alltrue([for s in values(local.services) : local.apps[s.app].site != null])
      error_message = "apps.yaml: apps with services need a site (CloudFront routes the service paths)."
    }
  }
}
