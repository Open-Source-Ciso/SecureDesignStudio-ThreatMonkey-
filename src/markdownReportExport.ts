import type { AssistantFinding } from "./designAssistant";
import type { PsDocument, PsFinding, Scenario } from "./types";
import { formatGuidanceReferences } from "./aiDesignGuidance";
import { nodeTypeLabel, dataClassificationLabel } from "./types";
import { nodeDfdSummary, flowDfdSummary } from "./dfdSemantics";

export interface MarkdownReportOptions {
  doc: PsDocument;
  scenario: Scenario;
  findings?: readonly (AssistantFinding | PsFinding)[];
  documentFileName?: string;
  appVersion?: string;
}

export function buildReviewReportMarkdown(options: MarkdownReportOptions): string {
  const { doc, scenario, findings = [], documentFileName = "ThreatModel.tma", appVersion = "1.0.69" } = options;

  const nodeIds = new Set(scenario.nodeIds);
  const edgeIds = new Set(scenario.edgeIds);
  const boundaryIds = new Set(scenario.boundaryIds);

  const nodes = doc.nodes.filter((node) => nodeIds.has(node.id));
  const edges = doc.edges.filter((edge) => edgeIds.has(edge.id));
  const boundaries = doc.boundaries.filter((boundary) => boundaryIds.has(boundary.id));

  const nodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const dataMap = new Map(doc.data.map((d) => [d.id, d]));

  const lines: string[] = [];

  // Header
  lines.push(`# Threat Model Security & Privacy Report`);
  lines.push(`**Scenario:** ${scenario.name}`);
  lines.push(`*Generated on:* ${new Date().toUTCString()} | *Model:* \`${documentFileName}\` | *Tool:* ThreatMonkey / SecureDesignStudio v${appVersion}`);
  lines.push("");

  if (scenario.description) {
    lines.push(`### Scenario Description`);
    lines.push(scenario.description);
    lines.push("");
  }

  // 1. Executive Summary
  lines.push(`## 1. Executive Summary`);
  lines.push(`This threat modeling assessment evaluates the data flow architecture, trust boundaries, authentication mechanisms, and personal data privacy requirements for **${scenario.name}**.`);
  lines.push("");
  lines.push(`| Metric | Value |`);
  lines.push(`|---|---|`);
  lines.push(`| **In-Scope Components** | ${nodes.length} nodes |`);
  lines.push(`| **Data Flows** | ${edges.length} interactions |`);
  lines.push(`| **Trust & Privacy Boundaries** | ${boundaries.length} boundaries |`);
  lines.push(`| **Identified Findings / Issues** | ${findings.length + doc.issues.length} total |`);
  lines.push("");

  // 2. System Architecture & Components
  lines.push(`## 2. System Architecture & Components`);
  lines.push("");
  lines.push(`| Component | Technology Type | DFD Role | Review Scope / Details |`);
  lines.push(`|---|---|---|---|`);
  for (const node of nodes) {
    const typeLbl = nodeTypeLabel(node.type, doc.nodeTypes);
    const dfd = nodeDfdSummary(node, doc, scenario);
    const desc = node.description ? node.description.replace(/\n+/g, " ") : "—";
    lines.push(`| **${node.title}** | ${typeLbl} | ${dfd} | ${desc} |`);
  }
  lines.push("");

  // 3. Trust & Privacy Boundaries
  if (boundaries.length > 0) {
    lines.push(`## 3. Trust & Privacy Boundaries`);
    lines.push("");
    lines.push(`| Boundary Name | Perimeter Type | Enclosed Components |`);
    lines.push(`|---|---|---|`);
    for (const boundary of boundaries) {
      const enclosed = (boundary.nodeIds ?? [])
        .map((nid) => nodeMap.get(nid)?.title ?? nid)
        .join(", ") || "None";
      lines.push(`| **${boundary.title}** | ${boundary.type.toUpperCase()} Boundary | ${enclosed} |`);
    }
    lines.push("");
  }

  // 4. Data Flows & Interaction Security
  lines.push(`## 4. Data Flows & Interaction Security`);
  lines.push("");
  lines.push(`| # | Flow Title | Source | Target | Protocol / Auth | Data Elements |`);
  lines.push(`|---|---|---|---|---|---|`);
  for (let idx = 0; idx < edges.length; idx++) {
    const edge = edges[idx];
    const src = nodeMap.get(edge.source)?.title ?? edge.source;
    const tgt = nodeMap.get(edge.target)?.title ?? edge.target;
    const dfd = flowDfdSummary(edge, doc, scenario);
    const reqData = (scenario.edgeRequestData?.[edge.id] ?? [])
      .map((id) => dataMap.get(id)?.name ?? id)
      .join(", ") || "None";
    lines.push(`| ${idx + 1} | **${edge.title || `Flow ${idx + 1}`}** | ${src} | ${tgt} | ${dfd} | ${reqData} |`);
  }
  lines.push("");

  // 5. Security & Privacy Findings
  lines.push(`## 5. Security & Privacy Findings`);
  if (findings.length === 0 && doc.issues.length === 0) {
    lines.push(`*No unresolved security or privacy findings recorded for this scenario.*`);
    lines.push("");
  } else {
    // Findings from AI or imported review
    if (findings.length > 0) {
      lines.push(`### Architectural Findings`);
      lines.push("");
      for (const finding of findings) {
        lines.push(`#### [${finding.severity.toUpperCase()}] ${finding.title}`);
        lines.push(`- **Category:** ${finding.category}`);
        lines.push(`- **Affected Elements:** ${finding.references.map((r) => `${r.kind} \`${r.label}\``).join(", ")}`);
        lines.push(`- **Rationale:** ${finding.rationale}`);
        lines.push(`- **Recommended Mitigation:** ${finding.recommendation}`);
        const guidance = formatGuidanceReferences(finding.guidanceReferences).trim();
        if (guidance) {
          lines.push(`- **Guidance:** ${guidance}`);
        }
        lines.push("");
      }
    }

    // Issues from analyzer rules & comments
    const relevantIssues = doc.issues.filter(
      (i) => i.scenarioIds.length === 0 || i.scenarioIds.includes(scenario.id)
    );
    if (relevantIssues.length > 0) {
      lines.push(`### Analyzer & Reviewer Issues`);
      lines.push("");
      for (const issue of relevantIssues) {
        const target = nodeMap.get(issue.targetId)?.title ?? issue.targetId;
        lines.push(`#### ${issue.title} (\`${issue.status}\`)`);
        lines.push(`- **Target:** ${issue.targetKind} **${target}**`);
        lines.push(`- **Description:** ${issue.description}`);
        if (issue.justification) {
          lines.push(`- **Justification:** ${issue.justification}`);
        }
        if (issue.resolutionLink) {
          lines.push(`- **Remediation Link:** [Reference Guide](${issue.resolutionLink})`);
        }
        lines.push("");
      }
    }
  }

  // 6. Data Classification & Privacy Inventory
  if (doc.data.length > 0) {
    lines.push(`## 6. Data Inventory & Classification`);
    lines.push("");
    lines.push(`| Data Element | Classification | Sample / Format |`);
    lines.push(`|---|---|---|`);
    for (const item of doc.data) {
      const cls = dataClassificationLabel(item.classification);
      const sample = item.sample ? item.sample.replace(/\n+/g, " ") : "—";
      lines.push(`| **${item.name}** | ${cls} | ${sample} |`);
    }
    lines.push("");
  }

  // Footer
  lines.push(`---`);
  lines.push(`*Report compiled by ThreatMonkey Architecture Review Studio.*`);

  return lines.join("\n");
}
