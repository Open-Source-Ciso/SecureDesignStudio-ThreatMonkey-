# Standalone Azure Instance: Architecture & Deployment Guide

This guide details how to redesign and deploy a dedicated, self-contained instance of **ThreatMonkey (SecureDesignStudio)** inside your organization's Microsoft Azure subscription.

---

## 1. Architectural Overview

A standalone Azure instance transitions the tool from an unmanaged, local-only developer script to an enterprise-governed threat modeling studio with centralized SSO, private AI inference, real-time collaboration, and persistent model repositories.

```mermaid
flowchart TB
  subgraph Client [Consultant / Engineer Browser]
    spa[ThreatMonkey React SPA]
  end

  subgraph Azure [Dedicated Enterprise Azure Subscription]
    subgraph Identity [Zero-Trust Identity]
      entra[Microsoft Entra ID / M365 SSO]
    end

    subgraph Host [Azure Static Web App - Standard Tier]
      swa[SWA Content Distribution]
      api_collab[api/collab-token Function]
      api_ai[api/design-assistant Function]
      api_ado[api/ado-work-items Function]
      api_storage[api/models Function]
    end

    subgraph Services [PaaS Services - Managed Identity Protected]
      wps[Azure Web PubSub Service<br/>Real-Time Encrypted Yjs Relay]
      aoai[Azure OpenAI Service<br/>Private GPT-4o Deployment]
      stg[Azure Blob Storage<br/>Threat Models Repository]
    end
  end

  Client -->|1. Authenticate via OAuth2/OIDC| entra
  Client -->|2. Load Static Assets| swa
  spa <-->|3. Encrypted Real-Time Collaboration| wps
  spa -->|4. Request Room Token| api_collab
  spa -->|5. AI Design & STRIDE Analysis| api_ai
  spa -->|6. Save / Version Model| api_storage
  
  api_collab -.->|Managed Identity RBAC| wps
  api_ai -.->|Cognitive Services OpenAI User| aoai
  api_storage -.->|Storage Blob Data Contributor| stg
```

---

## 2. Key Architectural Redesign Decisions

### A. Zero Secrets & Managed Identity (RBAC)
- **Elimination of API Keys:** The serverless functions never store connection strings or API keys in app settings.
- **System-Assigned Managed Identity:** The Static Web App is granted three specific Azure RBAC role assignments:
  1. `Cognitive Services OpenAI User` (`5e6a305f-3051-4d0d-83af-22e095c51281`) on the Azure OpenAI instance.
  2. `Web PubSub Service Owner` (`12e12e88-1247-4c2c-80a4-23f577cf79a5`) on the Web PubSub instance.
  3. `Storage Blob Data Contributor` (`ba92f5b4-2d11-453d-a403-e96b0029c9fe`) on the storage account.

### B. Enterprise SSO via Microsoft Entra ID
- In `staticwebapp.config.json`, the entire application boundary is restricted to authenticated corporate users:
  ```json
  {
    "routes": [
      {
        "route": "/*",
        "allowedRoles": ["authenticated"]
      }
    ],
    "responseOverrides": {
      "401": {
        "redirect": "/.auth/login/aad",
        "statusCode": 302
      }
    }
  }
  ```
- Anonymous access to model data is blocked at the edge.

### C. Persistent Cloud Model Repository
- Moving beyond local-only IndexedDB storage: Threat models (`.tma`) can be saved and versioned directly to an Azure Storage Blob container (`threat-models`).
- 30-day soft delete protects models from accidental deletion.

### D. Private, Governed AI (Zero Data Retention)
- Connects directly to a private Azure OpenAI resource deployed within your own tenant.
- Enforces Microsoft Azure OpenAI Zero Data Retention (ZDR) policy, guaranteeing client architectures and proprietary diagrams are never cached or used for model training.

---

## 3. Infrastructure as Code: Deployment with Bicep

The repository includes a turnkey Bicep template under `infra/main.bicep` that provisions all necessary cloud components in one automated transaction.

### Step 1: Log in and Set Target Subscription
```bash
az login
az account set --subscription "<YOUR_SUBSCRIPTION_ID_OR_NAME>"
```

### Step 2: Create a Resource Group
```bash
az group create \
  --name "rg-threatmonkey-prod" \
  --location "eastus"
```

### Step 3: Deploy the Infrastructure
```bash
az deployment group create \
  --resource-group "rg-threatmonkey-prod" \
  --template-file "infra/main.bicep" \
  --parameters \
    appName="threatmonkey" \
    openAiModelName="gpt-4o" \
    openAiDeploymentCapacity=30
```

### Deployment Outputs
The deployment returns:
- `staticWebAppDefaultHostname`: The generated URL of your Azure instance (e.g., `lemon-beach-1234.azurestaticapps.net`).
- `openAiEndpoint`: The private cognitive services endpoint.
- `webPubSubEndpoint`: The collaboration WebSocket endpoint.
- `storageAccountName`: The persistence storage account.

---

## 4. Continuous Deployment via GitHub Actions

The repository includes `.github/workflows/deploy-azure.yml`. To automate deployment:

1. Obtain the Static Web App deployment token:
   ```bash
   az staticwebapp secrets list \
     --name "threatmonkey-swa" \
     --resource-group "rg-threatmonkey-prod" \
     --query "properties.apiKey" -o tsv
   ```
2. In your GitHub repository settings, navigate to **Settings > Secrets and variables > Actions**.
3. Create a repository secret named `AZURE_STATIC_WEB_APPS_API_TOKEN` and paste the token.
4. On every commit to `main`, the workflow compiles the React application, builds the managed Functions API, and deploys the instance.

---

## 5. Custom Domain & SSL Configuration

To brand the instance for your organization (e.g., `https://threatmodeling.yourfirm.com`):

1. In the Azure Portal, open your Static Web App resource.
2. Select **Custom domains > Add**.
3. Enter your domain name and follow the validation prompt (CNAME record or TXT validation).
4. Azure automatically provisions and renews a free managed SSL/TLS certificate.

---

## 6. Alternative Pattern: Azure Container Apps (ACA) for Private VNet Enclaves

If your organization has strict compliance requirements forbidding public-facing PaaS endpoints:
- Instead of Azure Static Web Apps, build a single Docker image containing both the static build (`nginx` or `node`) and the API bridge.
- Deploy onto an **Azure Container Apps (ACA)** environment with an Internal Load Balancer integrated into a dedicated Azure Virtual Network (VNet).
- Access is restricted exclusively through enterprise VPN or ExpressRoute.
