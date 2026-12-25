variable "subscription_id" {
  type = string
}

variable "tenant_id" {
  type = string
}

variable "location" {
  type    = string
  default = "southeastasia"
}

variable "deployer_ip" {
  description = "The only address that may open the Temporal UI and the webhook sink"
  type        = string
}

variable "deploy_apps" {
  description = "false creates the platform; true adds the container apps once their images are in the registry"
  type        = bool
  default     = false
}

variable "image_tag" {
  type    = string
  default = "v1"
}

variable "postgres_sku" {
  description = "Burstable B1ms is refused in southeastasia for this subscription (SkuNotAvailable)"
  type        = string
  default     = "GP_Standard_D2ds_v4"
}
