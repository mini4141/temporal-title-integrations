# The apps find each other by name inside the environment: http://api, http://court, temporal:7233, mail:1025.
locals {
  registry   = azurerm_container_registry.main.login_server
  app_image  = "${local.registry}/tti/app:${var.image_tag}"
  tenant_url = "https://login.microsoftonline.com/${var.tenant_id}"
  telemetry  = ["node", "--import", "./packages/platform/src/telemetry.ts"]

  database_env = {
    DATABASE_URL     = { secret = "app-database-url" }
    PGSSL            = { value = "require" }
    TEMPORAL_ADDRESS = { value = "temporal:7233" }
  }
  traces_env = { APPLICATIONINSIGHTS_CONNECTION_STRING = { secret = "appinsights" } }

  stubs = { for name in ["tax", "records", "court", "sink"] : name => {
    image   = local.app_image
    command = ["node", "stubs/main.ts"]
    ingress = { port = 8080, external = name == "sink", restricted = name == "sink" }
    env     = { STUB = { value = name } }
  } }

  apps = merge(local.stubs, {
    temporal = {
      image   = "${local.registry}/temporalio/temporal:1.11.0"
      command = ["temporal", "server", "start-dev", "--ip", "0.0.0.0", "--headless", "--log-level", "warn"]
      ingress = { port = 7233, transport = "tcp" }
      env     = {}
    }
    temporal-ui = {
      image   = "${local.registry}/temporalio/ui:2.61.0"
      ingress = { port = 8080, external = true, restricted = true }
      env     = { TEMPORAL_ADDRESS = { value = "temporal:7233" } }
    }
    mail = {
      image   = "${local.registry}/axllent/mailpit:v1.28"
      ingress = { port = 1025, transport = "tcp" }
      env     = { MP_WEBHOOK_URL = { value = "http://sink/mail" }, MP_WEBHOOK_LIMIT = { value = "0" } }
    }
    api = {
      image   = local.app_image
      command = concat(local.telemetry, ["apps/api/src/main.ts"])
      ingress = { port = 8080 }
      env = merge(local.database_env, local.traces_env, {
        OTEL_SERVICE_NAME     = { value = "api" }
        OIDC_ISSUER           = { value = "${local.tenant_url}/v2.0" }
        OIDC_JWKS_URL         = { value = "${local.tenant_url}/discovery/v2.0/keys" }
        OIDC_AUDIENCE         = { value = azuread_application.api.client_id }
        OIDC_PORTAL_CLIENT_ID = { value = azuread_application.portal.client_id }
        OIDC_SCOPE            = { value = "openid profile offline_access api://tti-${local.suffix}/access" }
      })
    }
    worker = {
      image   = local.app_image
      command = concat(local.telemetry, ["apps/worker/src/main.ts"])
      cpu     = 1
      env = merge(local.database_env, local.traces_env, {
        OTEL_SERVICE_NAME = { value = "worker" }
        TAX_URL           = { value = "http://tax" }
        RECORDS_URL       = { value = "http://records" }
        COURT_URL         = { value = "http://court" }
        SMTP_URL          = { value = "smtp://mail:1025" }
        WEBHOOK_URL       = { value = "http://sink/hook" }
      })
    }
    portal = {
      image   = "${local.registry}/tti/portal:${var.image_tag}"
      ingress = { port = 8080, external = true }
      env = {
        # nginx resolves names itself and ignores the DNS search suffix, so it needs the full name
        API_UPSTREAM = { value = "http://api.internal.${azurerm_container_app_environment.main.default_domain}" }
        API_HOST     = { value = "api.internal.${azurerm_container_app_environment.main.default_domain}" }
        IDP_ORIGIN   = { value = "https://login.microsoftonline.com" }
      }
    }
  })
  # Network ranges of the environment itself, so that the apps can still reach the sink.
  allowed_ranges = { deployer = "${var.deployer_ip}/32", network = "10.80.0.0/16", platform = "100.64.0.0/10" }
}

resource "azurerm_container_app" "main" {
  for_each                     = var.deploy_apps ? toset(keys(local.apps)) : toset([])
  name                         = each.key
  resource_group_name          = azurerm_resource_group.main.name
  container_app_environment_id = azurerm_container_app_environment.main.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  tags                         = local.tags
  depends_on                   = [azurerm_key_vault_secret.main]

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.apps.id]
  }
  registry {
    server   = local.registry
    identity = azurerm_user_assigned_identity.apps.id
  }
  dynamic "secret" {
    for_each = toset([for e in values(local.apps[each.key].env) : e.secret if try(e.secret, null) != null])
    content {
      name                = secret.value
      key_vault_secret_id = azurerm_key_vault_secret.main[secret.value].versionless_id
      identity            = azurerm_user_assigned_identity.apps.id
    }
  }
  dynamic "ingress" {
    for_each = try([local.apps[each.key].ingress], [])
    content {
      target_port                = ingress.value.port
      exposed_port               = try(ingress.value.transport, "auto") == "tcp" ? ingress.value.port : null
      transport                  = try(ingress.value.transport, "auto")
      external_enabled           = try(ingress.value.external, false)
      allow_insecure_connections = try(ingress.value.transport, "auto") != "tcp" && each.key != "portal"
      traffic_weight {
        latest_revision = true
        percentage      = 100
      }
      dynamic "ip_security_restriction" {
        for_each = try(ingress.value.restricted, false) ? local.allowed_ranges : {}
        content {
          name             = ip_security_restriction.key
          action           = "Allow"
          ip_address_range = ip_security_restriction.value
        }
      }
    }
  }
  template {
    min_replicas = 1
    max_replicas = 1
    container {
      name    = each.key
      image   = local.apps[each.key].image
      cpu     = try(local.apps[each.key].cpu, 0.5)
      memory  = "${try(local.apps[each.key].cpu, 0.5) * 2}Gi"
      command = try(local.apps[each.key].command, null)
      dynamic "env" {
        for_each = local.apps[each.key].env
        content {
          name        = env.key
          value       = try(env.value.value, null)
          secret_name = try(env.value.secret, null)
        }
      }
    }
  }
}

# Runs once per deployment. It is the only place that holds the database owner's password.
resource "azurerm_container_app_job" "migrate" {
  count                        = var.deploy_apps ? 1 : 0
  name                         = "db-migrate"
  resource_group_name          = azurerm_resource_group.main.name
  location                     = var.location
  container_app_environment_id = azurerm_container_app_environment.main.id
  workload_profile_name        = "Consumption"
  replica_timeout_in_seconds   = 300
  replica_retry_limit          = 1
  tags                         = local.tags
  manual_trigger_config {
    parallelism              = 1
    replica_completion_count = 1
  }
  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.apps.id]
  }
  registry {
    server   = local.registry
    identity = azurerm_user_assigned_identity.apps.id
  }
  dynamic "secret" {
    for_each = toset(["admin-database-url", "app-db-password"])
    content {
      name                = secret.value
      key_vault_secret_id = azurerm_key_vault_secret.main[secret.value].versionless_id
      identity            = azurerm_user_assigned_identity.apps.id
    }
  }
  template {
    container {
      name    = "migrate"
      image   = local.app_image
      cpu     = 0.5
      memory  = "1Gi"
      command = ["node", "db/migrate.ts"]
      env {
        name        = "ADMIN_DATABASE_URL"
        secret_name = "admin-database-url"
      }
      env {
        name        = "APP_DB_PASSWORD"
        secret_name = "app-db-password"
      }
      env {
        name  = "PGSSL"
        value = "require"
      }
    }
  }
}
