# Three kinds of app registrations: the API (defines the roles), the portal (public client with PKCE) and
# service clients for the automated checks. All names start with "tti-", which destroy.sh and
# verify-destroyed.sh rely on.
locals {
  portal_url = "https://portal.${azurerm_container_app_environment.main.default_domain}"
  app_roles  = toset(["harbor.admin", "harbor.reviewer", "cove.admin", "cove.reviewer"])
  service_clients = {
    "harbor-admin"    = "harbor.admin"
    "harbor-reviewer" = "harbor.reviewer"
    "cove-reviewer"   = "cove.reviewer"
  }
}

resource "random_uuid" "role" {
  for_each = local.app_roles
}
resource "random_uuid" "scope" {}

resource "azuread_application" "api" {
  display_name     = "tti-api"
  sign_in_audience = "AzureADMyOrg"
  identifier_uris  = ["api://tti-${local.suffix}"]
  owners           = [data.azurerm_client_config.current.object_id]
  tags             = [local.slug]

  api {
    requested_access_token_version = 2
    oauth2_permission_scope {
      id                         = random_uuid.scope.result
      value                      = "access"
      type                       = "User"
      admin_consent_display_name = "Use the title order API"
      admin_consent_description  = "Lets the portal call the API as the signed-in user."
    }
  }
  dynamic "app_role" {
    for_each = local.app_roles
    content {
      id                   = random_uuid.role[app_role.value].result
      value                = app_role.value
      display_name         = app_role.value
      description          = "Tenant and role: ${app_role.value}"
      allowed_member_types = ["User", "Application"]
    }
  }
}

resource "azuread_service_principal" "api" {
  client_id                    = azuread_application.api.client_id
  app_role_assignment_required = true # nobody gets a token without a role
  owners                       = [data.azurerm_client_config.current.object_id]
}

resource "azuread_application" "portal" {
  display_name     = "tti-portal"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azurerm_client_config.current.object_id]
  tags             = [local.slug]
  single_page_application {
    redirect_uris = ["${local.portal_url}/callback"]
  }
  required_resource_access {
    resource_app_id = azuread_application.api.client_id
    resource_access {
      id   = random_uuid.scope.result
      type = "Scope"
    }
  }
}

resource "azuread_service_principal" "portal" {
  client_id = azuread_application.portal.client_id
  owners    = [data.azurerm_client_config.current.object_id]
}

resource "azuread_application_pre_authorized" "portal" {
  application_id       = azuread_application.api.id
  authorized_client_id = azuread_application.portal.client_id
  permission_ids       = [random_uuid.scope.result]
}

resource "time_offset" "secret_expiry" {
  offset_hours = 24
}

resource "azuread_application" "service" {
  for_each         = local.service_clients
  display_name     = "tti-svc-${each.key}"
  sign_in_audience = "AzureADMyOrg"
  owners           = [data.azurerm_client_config.current.object_id]
  tags             = [local.slug]
  password {
    display_name = "drill"
    end_date     = time_offset.secret_expiry.rfc3339
  }
}

resource "azuread_service_principal" "service" {
  for_each  = local.service_clients
  client_id = azuread_application.service[each.key].client_id
  owners    = [data.azurerm_client_config.current.object_id]
}

resource "azuread_app_role_assignment" "service" {
  for_each            = local.service_clients
  app_role_id         = random_uuid.role[each.value].result
  principal_object_id = azuread_service_principal.service[each.key].object_id
  resource_object_id  = azuread_service_principal.api.object_id
}
