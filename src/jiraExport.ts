import type { AssistantFinding } from "./designAssistant";
import type { PsDocument, PsFinding } from "./types";
import { formatGuidanceReferences } from "./aiDesignGuidance";

export const JIRA_CSV_MIME = "text/csv;charset=utf-8;";

export const JIRA_CSV_HEADERS = [
  "Issue Id",
  "Issue Type",
  "Summary",
  "Description",
  "Priority",
  "Status",
  "Labels",
  "Component",
  "Target Type",
  "Scenarios",
] as const;

function escapeCsvCell(value: unknown): string {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function mapSeverityToJiraPriority(severity: string | undefined): string {
  switch (severity?.toLowerCase()) {
    case "critical":
      return "Highest";
    case "high":
      return "High";
    case "medium":
      return "Medium";
    case "low":
      return "Low";
    default:
      return "Medium";
  }
}

function sanitizeLabel(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_-]/g, "-").replace(/^-+|-+$/g, "");
}

export function buildJiraCsv(
  doc: PsDocument,
  findings: readonly (AssistantFinding | PsFinding)[] = [],
  scenarioId?: string | null,
): string {
  const rows: string[][] = [];

  const targetName = (kind: string, id: string): string => {
    const list = kind === "node" ? doc.nodes : kind === "edge" ? doc.edges : doc.boundaries;
    return list.find((item) => item.id === id)?.title ?? `${id} (${kind})`;
  };

  const getScenarioNames = (ids: readonly string[]): string => {
    if (!ids || ids.length === 0) return "All Scenarios";
    return ids
      .map((id) => doc.scenarios.find((s) => s.id === id)?.name ?? id)
      .join(", ");
  };

  // 1. Process AI / Review Findings
  for (const finding of findings) {
    const primaryRef = finding.references[0];
    const compName = primaryRef ? primaryRef.label || targetName(primaryRef.kind, primaryRef.id) : "System Architecture";
    const targetType = primaryRef ? primaryRef.kind : "model";

    const descParts = [
      `*Threat Category:* ${finding.category}`,
      `*Severity:* ${finding.severity.toUpperCase()}`,
      `\n*Rationale / Weakness:*\n${finding.rationale}`,
      `\n*Recommended Mitigation:*\n${finding.recommendation}`,
    ];

    if (finding.references.length > 0) {
      const refList = finding.references
        .map((r) => `* ${r.kind}: ${r.label} (ID: ${r.id})`)
        .join("\n");
      descParts.push(`\n*Affected Architecture Elements:*\n${refList}`);
    }

    const guidance = formatGuidanceReferences(finding.guidanceReferences).trim();
    if (guidance) {
      descParts.push(`\n*Security Guidance References:*\n${guidance}`);
    }

    const categoryLabel = sanitizeLabel(finding.category);
    const labels = ["threat-model", "sds-finding", categoryLabel].filter(Boolean).join(" ");
    const status = "status" in finding && finding.status === "Resolved" ? "Done" : "To Do";

    rows.push([
      finding.id,
      finding.workItemType || "Security Finding",
      `[ThreatModel: ${finding.category}] ${finding.title}`,
      descParts.join("\n"),
      mapSeverityToJiraPriority(finding.severity),
      status,
      labels,
      compName,
      targetType,
      "All Scenarios",
    ]);
  }

  // 2. Process Document Issues (Analyzer rules & manual notes)
  const filteredIssues = scenarioId
    ? doc.issues.filter((issue) => issue.scenarioIds.length === 0 || issue.scenarioIds.includes(scenarioId))
    : doc.issues;

  for (const issue of filteredIssues) {
    const compName = targetName(issue.targetKind, issue.targetId);
    const descParts = [
      `*Origin:* ${issue.origin ?? (issue.kind ? `Rule: ${issue.kind}` : "Review Note")}`,
      `*Target:* ${issue.targetKind} - ${compName}`,
      `\n*Description:*\n${issue.description}`,
    ];

    if (issue.justification) {
      descParts.push(`\n*Reviewer Justification:*\n${issue.justification}`);
    }
    if (issue.resolutionLink) {
      descParts.push(`\n*Remediation Guide:*\n${issue.resolutionLink}`);
    }
    if (issue.replies.length > 0) {
      const replyNotes = issue.replies
        .map((r) => `* [${new Date(r.createdAt).toISOString()}] ${r.text}`)
        .join("\n");
      descParts.push(`\n*Discussion Thread:*\n${replyNotes}`);
    }

    const labels = ["threat-model", "sds-issue", sanitizeLabel(issue.kind || "manual")].filter(Boolean).join(" ");
    const status = issue.status === "Resolved" ? "Done" : "To Do";

    rows.push([
      issue.id,
      "Bug",
      `[ThreatModel: ${issue.targetKind}] ${issue.title}`,
      descParts.join("\n"),
      "Medium",
      status,
      labels,
      compName,
      issue.targetKind,
      getScenarioNames(issue.scenarioIds),
    ]);
  }

  const csvContent = [
    JIRA_CSV_HEADERS.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ].join("\r\n");

  return csvContent;
}
