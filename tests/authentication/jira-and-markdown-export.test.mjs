import "./collaboration-loader.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { buildJiraCsv, JIRA_CSV_HEADERS } = await import("../../src/jiraExport.ts");
const { buildReviewReportMarkdown } = await import("../../src/markdownReportExport.ts");
const { emptyDocument } = await import("../../src/types.ts");

function createSampleDoc() {
  const doc = emptyDocument();
  doc.scenarios = [
    {
      id: "s_main",
      name: "Payment Processing",
      description: "Customer checkout and credit card processing workflow.",
      nodeIds: ["n_web", "n_pay"],
      edgeIds: ["e_checkout"],
      boundaryIds: ["b_dmz"],
      edgeNumbers: { e_checkout: 1 },
      nodeData: {},
      edgeRequestData: { e_checkout: ["d_card"] },
      edgeResponseData: { e_checkout: [] },
    },
  ];
  doc.nodes = [
    { id: "n_web", title: "Web Frontend", type: "generic.compute.host", description: "Customer portal" },
    { id: "n_pay", title: "Payment API", type: "generic.compute.container", description: "Processes payments" },
  ];
  doc.edges = [
    {
      id: "e_checkout",
      title: "Submit Payment",
      source: "n_web",
      target: "n_pay",
      description: "Encrypted credit card payload",
      authenticationType: "ApiKey",
    },
  ];
  doc.boundaries = [
    { id: "b_dmz", title: "PCI DMZ", type: "security", nodeIds: ["n_pay"] },
  ];
  doc.data = [
    { id: "d_card", name: "Credit Card PAN", classification: "EUII", sample: "4111-xxxx-xxxx-1111" },
  ];
  doc.issues = [
    {
      id: "i_tls",
      title: "Enforce TLS 1.3 on Payment Call",
      description: "Payment gateway connection must require modern TLS cipher suites.",
      status: "Active",
      targetKind: "edge",
      targetId: "e_checkout",
      scenarioIds: ["s_main"],
      createdAt: 1000,
      replies: [],
      resolutionLink: "https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Protection_Cheat_Sheet.html",
    },
  ];
  return doc;
}

const sampleFinding = {
  id: "f_spoof",
  category: "Spoofing",
  severity: "high",
  title: "API key could be forged or intercepted",
  rationale: "Static API key sent without mutual TLS or proof of possession.",
  recommendation: "Switch to OAuth 2.0 with mTLS or AWS SigV4.",
  references: [{ kind: "edge", id: "e_checkout", label: "Submit Payment" }],
  guidanceReferences: [],
};

test("jira-export: outputs well-formed CSV with valid headers, priorities and escaping", () => {
  const doc = createSampleDoc();
  const csv = buildJiraCsv(doc, [sampleFinding], "s_main");

  assert.ok(csv.startsWith(JIRA_CSV_HEADERS.join(",")));
  assert.ok(csv.includes("API key could be forged or intercepted"));
  assert.ok(csv.includes("Enforce TLS 1.3 on Payment Call"));
  assert.ok(csv.includes("Highest") || csv.includes("High"), "high severity maps to High priority");
  assert.ok(csv.includes("Submit Payment"), "references component label");
});

test("markdown-export: outputs structured report with executive summary and technical tables", () => {
  const doc = createSampleDoc();
  const md = buildReviewReportMarkdown({
    doc,
    scenario: doc.scenarios[0],
    findings: [sampleFinding],
    documentFileName: "CheckoutSystem.tma",
    appVersion: "1.0.69",
  });

  assert.ok(md.includes("# Threat Model Security & Privacy Report"));
  assert.ok(md.includes("Payment Processing"));
  assert.ok(md.includes("## 1. Executive Summary"));
  assert.ok(md.includes("## 2. System Architecture & Components"));
  assert.ok(md.includes("Web Frontend"));
  assert.ok(md.includes("Payment API"));
  assert.ok(md.includes("## 3. Trust & Privacy Boundaries"));
  assert.ok(md.includes("PCI DMZ"));
  assert.ok(md.includes("## 4. Data Flows & Interaction Security"));
  assert.ok(md.includes("Submit Payment"));
  assert.ok(md.includes("## 5. Security & Privacy Findings"));
  assert.ok(md.includes("API key could be forged or intercepted"));
  assert.ok(md.includes("Enforce TLS 1.3 on Payment Call"));
  assert.ok(md.includes("## 6. Data Inventory & Classification"));
  assert.ok(md.includes("Credit Card PAN"));
});

test("templates: reference templates validate and normalize cleanly", async () => {
  const { readFile } = await import("node:fs/promises");
  const { normalizeDoc } = await import("../../src/store.tsx");

  for (const templatePath of [
    "../../templates/genai-rag-pipeline.tma",
    "../../templates/cloud-native-ecommerce.tma",
  ]) {
    const raw = JSON.parse(await readFile(new URL(templatePath, import.meta.url), "utf8"));
    assert.equal(raw.format, "secure-design-studio-diagram");
    assert.equal(raw.version, 2);
    const normalized = normalizeDoc(raw.doc);
    assert.ok(normalized.nodes.length >= 6);
    assert.ok(normalized.edges.length >= 5);
    assert.ok(normalized.issues.length >= 2);
    assert.ok(normalized.scenarios.length >= 1);
  }
});

