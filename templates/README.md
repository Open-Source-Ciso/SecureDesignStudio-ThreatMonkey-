# ThreatMonkey Reference Architecture Templates

These pre-built `.tma` threat modeling templates enable security consultants to kick off threat modeling workshops with clients in minutes rather than starting from a blank canvas.

## Available Templates

### 1. Generative AI & RAG Pipeline (`genai-rag-pipeline.tma`)
- **Use Case:** AI Knowledge Assistants, Enterprise Search, Customer Support Copilots.
- **Key Architecture Patterns:**
  - Ingress API Gateway with OAuth2/OIDC token validation.
  - RAG Orchestrator handling prompt augmentation and embedding generation.
  - Vector Database with document-level Access Control List (ACL) enforcement.
  - Managed Foundational LLM (Azure OpenAI, AWS Bedrock, Anthropic Claude).
  - Centralized audit and telemetry logging.
- **Pre-Configured Threat Vectors:**
  - OWASP Top 10 for LLMs: **LLM01 Prompt Injection** (Direct & Indirect via retrieved chunks).
  - **LLM06 Sensitive Information Disclosure** (Cross-tenant vector search leakage).
  - Data privacy boundaries for sensitive enterprise prompts.

### 2. Cloud-Native E-Commerce & Payment Gateway (`cloud-native-ecommerce.tma`)
- **Use Case:** Retail checkout, SaaS billing pipelines, customer order management.
- **Key Architecture Patterns:**
  - Public DMZ with Cloud WAF and Application Load Balancer.
  - Containerized Checkout microservice with Managed Identity database authentication.
  - Third-party Payment Processor for client-side card tokenization.
  - Asynchronous event bus for order fulfillment.
- **Pre-Configured Threat Vectors:**
  - **PCI-DSS Scope Minimization:** Ensuring PAN and CVV never touch the application perimeter.
  - **Transaction Replay & Idempotency:** Guarding against double-charges on network retries.

## How Consultants Use These Templates in Engagements

1. **Open the Model:** Launch SecureDesignStudio / ThreatMonkey (online or using the 2.9MB standalone HTML) and choose **File > Open**, selecting `templates/genai-rag-pipeline.tma`.
2. **Customize Component Names:** In the workshop with client architects, update node titles and endpoints to match the client's actual systems (e.g. rename "API Gateway" to "Kong Ingress" or "AWS API Gateway").
3. **Walk Data Flow Sequences:** Switch to **View > Sequence** to walk developers through each call step, confirming authentication types, TLS versions, and payload classifications.
4. **Review & Triage:** Execute **Review > Analyze** to discover architectural gaps, and review the pre-populated OWASP LLM issues.
5. **Export Client Deliverables:**
   - **File > Export > Review report (.html)** for an interactive client report.
   - **File > Export > Markdown report (.md)** to commit threat model documentation directly into the client's Git repository.
   - **File > Export > Jira issues (.csv)** to import remediation tasks directly into the client's development backlog.
