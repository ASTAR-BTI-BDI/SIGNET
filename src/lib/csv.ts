import type { D3GraphData } from "@/types";

export function convertToCSV(
  data: Record<string, unknown>[],
  headers: string[],
): string {
  const csvRows = [];

  csvRows.push(headers.join(","));

  for (const row of data) {
    const values = headers.map((header) => {
      const value = row[header];
      if (value === null || value === undefined) {
        return "";
      }
      const stringValue = String(value);
      if (
        stringValue.includes(",") ||
        stringValue.includes('"') ||
        stringValue.includes("\n")
      ) {
        return `"${stringValue.replace(/"/g, '""')}"`;
      }
      return stringValue;
    });
    csvRows.push(values.join(","));
  }

  return csvRows.join("\n");
}

export function downloadCSV(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");

  if (link.download !== undefined) {
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

export function nodesToCSV(nodes: D3GraphData["nodes"]): string {
  const headers = [
    "name",
    "id",
    "type",
    "taxon",
    "symbol",
    "aliases",
    "uniprot_id",
  ];
  return convertToCSV(
    nodes.map((node) => ({
      name: node.name || "",
      id: node.id,
      type: node.type,
      taxon: node.taxon || "",
      symbol: node.symbol || "",
      aliases: node.aliases?.join("; ") || "",
      uniprot_id: node.uniprot_id || "",
    })),
    headers,
  );
}

// A hub node's edge can have thousands of documents, which would exceed
// Excel's per-cell limit (32,767 chars). Cap the ids written per row;
// documents_count keeps the true total.
const CSV_DOC_SAMPLE_SIZE = 50;

// One row per supporting document, so no document is dropped by the cap.
export function linksToDocsCSV(
  links: D3GraphData["links"],
  nodes: D3GraphData["nodes"],
): string {
  const nameById = new Map(nodes.map((node) => [node.id, node.name]));
  const headers = [
    "source",
    "source_name",
    "target",
    "target_name",
    "type",
    "doc_id",
    "score",
  ];
  const rows = links.flatMap((link) =>
    (link.docs ?? []).map((doc) => ({
      source: link.source,
      source_name: nameById.get(link.source) || "",
      target: link.target,
      target_name: nameById.get(link.target) || "",
      type: link.type,
      doc_id: doc.doc_id,
      score: doc.score,
    })),
  );
  return convertToCSV(rows, headers);
}

export function linksToCSV(
  links: D3GraphData["links"],
  nodes: D3GraphData["nodes"],
): string {
  const nameById = new Map(nodes.map((node) => [node.id, node.name]));
  const headers = [
    "source",
    "source_name",
    "target",
    "target_name",
    "type",
    "documents_count",
    "top_document_ids",
  ];
  return convertToCSV(
    links.map((link) => {
      const totalDocs = link.docs?.length ?? 0;
      const sample = link.docs?.slice(0, CSV_DOC_SAMPLE_SIZE) ?? [];
      const idList = sample.map((doc) => doc.doc_id).join("; ");
      return {
        source: link.source,
        source_name: nameById.get(link.source) || "",
        target: link.target,
        target_name: nameById.get(link.target) || "",
        type: link.type,
        documents_count: totalDocs,
        top_document_ids: idList,
      };
    }),
    headers,
  );
}
