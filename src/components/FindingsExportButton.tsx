import { useEffect, useState } from "react";
import { useStore } from "../store";
import { useUiShell } from "../uiShell";
import { createFindingsWorkbook, FINDINGS_WORKBOOK_MIME } from "../findingsExport";
import { downloadBlob, safeFileStem } from "../reportExport";
import { buildJiraCsv, JIRA_CSV_MIME } from "../jiraExport";
import { buildReviewReportMarkdown } from "../markdownReportExport";

export function FindingsExportButton({ compact = false }: { compact?: boolean }) {
  const { doc, activeScenarioId, documentSessionId, assistantFindings, acceptedFindingIds, assistantAnalysis, diffChanges, diffFileName } = useStore();
  const { documentFileName } = useUiShell();
  const [error, setError] = useState("");
  useEffect(() => { setError(""); }, [documentSessionId]);

  const onExportExcel = (event: React.MouseEvent<HTMLButtonElement>) => {
    try {
      if (assistantAnalysis && assistantAnalysis.documentSessionId !== documentSessionId) {
        throw new Error("The AI results belong to a different model. Run AI Analysis again before exporting.");
      }
      const bytes = createFindingsWorkbook(doc, assistantFindings, acceptedFindingIds, assistantAnalysis, new Date(),
        { fileName: diffFileName, changes: diffChanges });
      downloadBlob(new Blob([Uint8Array.from(bytes).buffer], { type: FINDINGS_WORKBOOK_MIME }),
        `${safeFileStem(documentFileName)}-inspector.xlsx`, event.currentTarget.ownerDocument);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The inspector workbook could not be exported.");
    }
  };

  const onExportJira = (event: React.MouseEvent<HTMLButtonElement>) => {
    try {
      const csv = buildJiraCsv(doc, assistantFindings, activeScenarioId);
      downloadBlob(new Blob([csv], { type: JIRA_CSV_MIME }),
        `${safeFileStem(documentFileName)}-jira-issues.csv`, event.currentTarget.ownerDocument);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Jira issues could not be exported.");
    }
  };

  const onExportMarkdown = (event: React.MouseEvent<HTMLButtonElement>) => {
    try {
      const scenario = doc.scenarios.find(s => s.id === activeScenarioId) ?? doc.scenarios[0];
      if (!scenario) throw new Error("No active scenario found to export.");
      const md = buildReviewReportMarkdown({
        doc,
        scenario,
        findings: assistantFindings,
        documentFileName,
      });
      downloadBlob(new Blob([md], { type: "text/markdown;charset=utf-8;" }),
        `${safeFileStem(documentFileName)}-findings-report.md`, event.currentTarget.ownerDocument);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Markdown report could not be exported.");
    }
  };

  return (
    <div className="ps-findings-export" style={{ display: "inline-flex", gap: "6px", alignItems: "center" }}>
      <button
        type="button"
        aria-label="Export all inspector data (.xlsx)"
        title="Export every inspector tab across all scenarios, including filtered-out and resolved records, comparison changes and retained AI findings."
        onClick={onExportExcel}
      >
        {compact ? "Excel (.xlsx)" : "Export Excel (.xlsx)"}
      </button>
      <button
        type="button"
        aria-label="Export findings as Jira CSV (.csv)"
        title="Export findings and issues formatted for Atlassian Jira CSV backlog import."
        onClick={onExportJira}
      >
        {compact ? "Jira (.csv)" : "Export Jira (.csv)"}
      </button>
      <button
        type="button"
        aria-label="Export findings as Markdown (.md)"
        title="Export a comprehensive threat modeling and findings report in Markdown format for Confluence, Notion, or Git."
        onClick={onExportMarkdown}
      >
        {compact ? "Markdown (.md)" : "Export Markdown (.md)"}
      </button>
      {error && <p className="ps-assistant-error" role="alert">{error}</p>}
    </div>
  );
}
