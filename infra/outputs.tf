output "registry" { value = azurerm_container_registry.main.name }
output "key_vault" { value = azurerm_key_vault.main.name }
output "workspace_id" { value = azurerm_log_analytics_workspace.main.workspace_id }
output "api_scope" { value = "api://tti-${local.suffix}/.default" }
output "portal_url" { value = local.portal_url }
output "sink_url" { value = "https://sink.${azurerm_container_app_environment.main.default_domain}" }
output "temporal_ui_url" { value = "https://temporal-ui.${azurerm_container_app_environment.main.default_domain}" }
