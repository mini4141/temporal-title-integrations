data "azurerm_client_config" "current" {}

locals {
  slug   = "temporal-title-integrations"
  suffix = random_string.suffix.result
  tags   = { Project = local.slug, Ephemeral = "true", ManagedBy = "terraform", Owner = "alvieirvansyah" }
}

resource "random_string" "suffix" {
  length  = 5
  upper   = false
  special = false
}

resource "azurerm_resource_group" "main" {
  name     = "rg-${local.slug}"
  location = var.location
  tags     = local.tags
}

# ---------- logs and traces ----------
resource "azurerm_log_analytics_workspace" "main" {
  name                = "law-tti-${local.suffix}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  sku                 = "PerGB2018"
  retention_in_days   = 30 # the lowest value this SKU accepts; destroyed with the group
  tags                = local.tags
}

resource "azurerm_application_insights" "main" {
  name                = "appi-tti-${local.suffix}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  workspace_id        = azurerm_log_analytics_workspace.main.id
  application_type    = "web"
  tags                = local.tags
}

# ---------- network ----------
resource "azurerm_virtual_network" "main" {
  name                = "vnet-tti"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  address_space       = ["10.80.0.0/16"]
  tags                = local.tags
}

resource "azurerm_subnet" "apps" {
  name                 = "snet-apps"
  resource_group_name  = azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.80.0.0/23"]
  delegation {
    name = "container-apps"
    service_delegation {
      name    = "Microsoft.App/environments"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}

resource "azurerm_subnet" "postgres" {
  name                 = "snet-postgres"
  resource_group_name  = azurerm_resource_group.main.name
  virtual_network_name = azurerm_virtual_network.main.name
  address_prefixes     = ["10.80.2.0/28"]
  delegation {
    name = "postgres"
    service_delegation {
      name    = "Microsoft.DBforPostgreSQL/flexibleServers"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
  lifecycle {
    ignore_changes = [service_endpoints] # Azure adds Microsoft.Storage for the server
  }
}

resource "azurerm_private_dns_zone" "postgres" {
  name                = "tti-${local.suffix}.private.postgres.database.azure.com"
  resource_group_name = azurerm_resource_group.main.name
  tags                = local.tags
}

resource "azurerm_private_dns_zone_virtual_network_link" "postgres" {
  name                  = "postgres"
  resource_group_name   = azurerm_resource_group.main.name
  private_dns_zone_name = azurerm_private_dns_zone.postgres.name
  virtual_network_id    = azurerm_virtual_network.main.id
  tags                  = local.tags
}

# ---------- PostgreSQL, reachable only inside the network ----------
resource "random_password" "postgres" {
  for_each    = toset(["admin", "app"])
  length      = 30
  special     = false
  min_upper   = 2
  min_lower   = 2
  min_numeric = 2
}

resource "azurerm_postgresql_flexible_server" "main" {
  name                          = "psql-tti-${local.suffix}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = var.location
  version                       = "17"
  sku_name                      = var.postgres_sku
  storage_mb                    = 32768
  backup_retention_days         = 7
  delegated_subnet_id           = azurerm_subnet.postgres.id
  private_dns_zone_id           = azurerm_private_dns_zone.postgres.id
  public_network_access_enabled = false
  administrator_login           = "title"
  administrator_password        = random_password.postgres["admin"].result
  tags                          = local.tags
  depends_on                    = [azurerm_private_dns_zone_virtual_network_link.postgres]
  lifecycle {
    ignore_changes = [zone]
  }
}

resource "azurerm_postgresql_flexible_server_database" "title" {
  name      = "title"
  server_id = azurerm_postgresql_flexible_server.main.id
  charset   = "UTF8"
  collation = "en_US.utf8"
}

# ---------- registry and identity of the apps ----------
resource "azurerm_container_registry" "main" {
  name                = "acrtti${local.suffix}"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  sku                 = "Basic"
  admin_enabled       = false
  tags                = local.tags
}

resource "azurerm_user_assigned_identity" "apps" {
  name                = "id-tti-apps"
  resource_group_name = azurerm_resource_group.main.name
  location            = var.location
  tags                = local.tags
}

resource "azurerm_role_assignment" "registry_pull" {
  scope                = azurerm_container_registry.main.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_user_assigned_identity.apps.principal_id
}

# ---------- Key Vault ----------
resource "azurerm_key_vault" "main" {
  name                       = "kv-tti-${local.suffix}"
  resource_group_name        = azurerm_resource_group.main.name
  location                   = var.location
  tenant_id                  = var.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = false
  soft_delete_retention_days = 7
  tags                       = local.tags
}

resource "azurerm_role_assignment" "vault_deployer" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_role_assignment" "vault_apps" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.apps.principal_id
}

resource "time_sleep" "role_propagation" {
  create_duration = "60s"
  depends_on = [
    azurerm_role_assignment.vault_deployer,
    azurerm_role_assignment.vault_apps,
    azurerm_role_assignment.registry_pull,
  ]
}

locals {
  database_host = "${azurerm_postgresql_flexible_server.main.fqdn}:5432/${azurerm_postgresql_flexible_server_database.title.name}"
  secrets = merge(
    {
      "admin-database-url" = "postgres://title:${random_password.postgres["admin"].result}@${local.database_host}"
      "app-database-url"   = "postgres://title_app:${random_password.postgres["app"].result}@${local.database_host}"
      "app-db-password"    = random_password.postgres["app"].result
      "appinsights"        = azurerm_application_insights.main.connection_string
    },
    # Used by the smoke test and the drill, never by an app.
    { for name, client in azuread_application.service : "svc-${name}" => jsonencode({
      id     = client.client_id
      secret = one(client.password[*].value)
    }) },
  )
}

resource "azurerm_key_vault_secret" "main" {
  for_each     = nonsensitive(toset(keys(local.secrets)))
  name         = each.key
  value        = local.secrets[each.key]
  key_vault_id = azurerm_key_vault.main.id
  tags         = local.tags
  depends_on   = [time_sleep.role_propagation]
}

# ---------- Container Apps environment ----------
resource "azurerm_container_app_environment" "main" {
  name                       = "cae-tti"
  resource_group_name        = azurerm_resource_group.main.name
  location                   = var.location
  logs_destination           = "log-analytics"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
  infrastructure_subnet_id   = azurerm_subnet.apps.id
  tags                       = local.tags
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
  lifecycle {
    ignore_changes = [infrastructure_resource_group_name]
  }
}
