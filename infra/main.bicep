@description('Primary Azure region for all deployed resources')
param location string = resourceGroup().location

@description('Deployment prefix/name for the standalone ThreatMonkey instance')
@minLength(3)
@maxLength(24)
param appName string = 'threatmonkey-${uniqueString(resourceGroup().id)}'

@description('SKU tier for Azure Static Web Apps')
@allowed([
  'Free'
  'Standard'
])
param staticWebAppSku string = 'Standard'

@description('SKU for Azure Web PubSub service (collaboration relay)')
param webPubSubSku string = 'Standard_S1'

@description('Name of the Azure OpenAI model deployment')
param openAiModelName string = 'gpt-4o'

@description('Version of the Azure OpenAI model')
param openAiModelVersion string = '2024-08-06'

@description('Capacity for OpenAI deployment in thousands of tokens per minute (TPM)')
param openAiDeploymentCapacity int = 30

var cleanAppName = toLower(replace(appName, '-', ''))

// ---------------------------------------------------------------------------
// 1. Storage Account for Model Persistence & Workspaces
// ---------------------------------------------------------------------------
resource storageAccount 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: take('${cleanAppName}stg', 24)
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-01-01' = {
  parent: storageAccount
  name: 'default'
  properties: {
    deleteRetentionPolicy: {
      enabled: true
      days: 30
    }
  }
}

resource modelsContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-01-01' = {
  parent: blobService
  name: 'threat-models'
  properties: {
    publicAccess: 'None'
  }
}

// ---------------------------------------------------------------------------
// 2. Azure Web PubSub for Real-Time Multi-User Collaboration
// ---------------------------------------------------------------------------
resource webPubSub 'Microsoft.SignalRService/webPubSub@2023-02-01' = {
  name: '${appName}-wps'
  location: location
  sku: {
    name: webPubSubSku
    capacity: 1
  }
  properties: {
    disableLocalAuth: true
    liveTraceConfiguration: {
      enabled: 'false'
    }
    tls: {
      clientCertEnabled: false
    }
  }
}

resource webPubSubHub 'Microsoft.SignalRService/webPubSub/hubs@2023-02-01' = {
  parent: webPubSub
  name: 'privsec'
  properties: {
    anonymousConnectPolicy: 'allow'
  }
}

// ---------------------------------------------------------------------------
// 3. Azure OpenAI Service for the AI Design Assistant
// ---------------------------------------------------------------------------
resource openAiAccount 'Microsoft.CognitiveServices/accounts@2023-05-01' = {
  name: '${appName}-ai'
  location: location
  kind: 'OpenAI'
  sku: {
    name: 'S0'
  }
  properties: {
    customSubDomainName: '${cleanAppName}ai'
    publicNetworkAccess: 'Enabled'
    disableLocalAuth: false
  }
}

resource openAiDeployment 'Microsoft.CognitiveServices/accounts/deployments@2023-05-01' = {
  parent: openAiAccount
  name: openAiModelName
  sku: {
    name: 'Standard'
    capacity: openAiDeploymentCapacity
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: openAiModelName
      version: openAiModelVersion
    }
    raiPolicyName: 'Microsoft.Default'
  }
}

// ---------------------------------------------------------------------------
// 4. Azure Static Web App (Front-End & Managed Functions)
// ---------------------------------------------------------------------------
resource staticWebApp 'Microsoft.Web/staticSites@2023-01-01' = {
  name: '${appName}-swa'
  location: location
  sku: {
    name: staticWebAppSku
    tier: staticWebAppSku
  }
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    allowConfigFileUpdates: true
    stagingEnvironmentPolicy: 'Enabled'
  }
}

// Static Web App Application Settings (Linked Environment Variables)
resource staticWebAppAppSettings 'Microsoft.Web/staticSites/config@2023-01-01' = {
  parent: staticWebApp
  name: 'appsettings'
  properties: {
    AZURE_OPENAI_ENDPOINT: openAiAccount.properties.endpoint
    AZURE_AI_ENDPOINT: openAiAccount.properties.endpoint
    MODEL_DEPLOYMENT_NAME: openAiModelName
    WEB_PUBSUB_ENDPOINT: 'https://${webPubSub.properties.hostName}'
    WEB_PUBSUB_HUB: 'privsec'
    STORAGE_ACCOUNT_NAME: storageAccount.name
    STORAGE_CONTAINER_NAME: 'threat-models'
    SDS_ADO_RELAY_ENABLED: '1'
  }
}

// ---------------------------------------------------------------------------
// 5. Managed Identity Role Assignments (Zero Shared Keys / Passwords)
// ---------------------------------------------------------------------------
// Cognitive Services OpenAI User: 5e6a305f-3051-4d0d-83af-22e095c51281
resource openAiRoleAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(openAiAccount.id, staticWebApp.id, '5e6a305f-3051-4d0d-83af-22e095c51281')
  scope: openAiAccount
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '5e6a305f-3051-4d0d-83af-22e095c51281')
    principalId: staticWebApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// Web PubSub Service Owner: 12e12e88-1247-4c2c-80a4-23f577cf79a5
resource webPubSubRoleAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(webPubSub.id, staticWebApp.id, '12e12e88-1247-4c2c-80a4-23f577cf79a5')
  scope: webPubSub
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '12e12e88-1247-4c2c-80a4-23f577cf79a5')
    principalId: staticWebApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// Storage Blob Data Contributor: ba92f5b4-2d11-453d-a403-e96b0029c9fe
resource storageRoleAssignment 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storageAccount.id, staticWebApp.id, 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
  scope: storageAccount
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
    principalId: staticWebApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------
output staticWebAppDefaultHostname string = staticWebApp.properties.defaultHostname
output staticWebAppName string = staticWebApp.name
output openAiEndpoint string = openAiAccount.properties.endpoint
output webPubSubEndpoint string = 'https://${webPubSub.properties.hostName}'
output storageAccountName string = storageAccount.name
