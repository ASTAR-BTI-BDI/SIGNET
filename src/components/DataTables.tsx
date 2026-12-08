"use client";

import React, { useState, useEffect, useMemo } from "react";
import Select from "react-select";
import type { D3GraphData } from "@/types";
import { getNodeTailwindColor, getEdgeColor } from "@/lib/nodeStyles";
import { nodesToCSV, linksToCSV, linksToDocsCSV, downloadCSV } from "@/lib/csv";

interface SelectOption {
  value: string;
  label: string;
}

interface DataTablesProps {
  data: D3GraphData;
  selectedNode?: D3GraphData["nodes"][0] | null;
  selectedEdge?: D3GraphData["links"][0] | null;
  onNodeSelect?: (node: D3GraphData["nodes"][0]) => void;
  onEdgeSelect?: (edge: D3GraphData["links"][0]) => void;
}

export default function DataTables({
  data,
  selectedNode,
  selectedEdge,
  onNodeSelect,
  onEdgeSelect,
}: DataTablesProps) {
  const { nodes, links } = data;
  const [activeTab, setActiveTab] = useState<"nodes" | "links">("nodes");
  // `document` exists immediately on the client, but not during SSR — using
  // `typeof document !== "undefined"` directly makes the very first client
  // render (hydration) disagree with the server-rendered HTML. Gate on
  // mount instead so both passes render the portal target as null.
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
  }, []);
  const [expandedLinks, setExpandedLinks] = useState<Map<string, number>>(
    new Map(),
  );
  const [expandedAliases, setExpandedAliases] = useState<Set<string>>(
    new Set(),
  );

  useEffect(() => {
    setExpandedLinks(new Map());
    setExpandedAliases(new Set());
  }, [data]);

  const [nameFilter, setNameFilter] = useState<SelectOption | null>(null);
  const [idFilter, setIdFilter] = useState<SelectOption | null>(null);
  const [typeFilter, setTypeFilter] = useState<SelectOption | null>(null);
  const [taxonFilter, setTaxonFilter] = useState<SelectOption | null>(null);

  const [sourceFilter, setSourceFilter] = useState<SelectOption | null>(null);
  const [targetFilter, setTargetFilter] = useState<SelectOption | null>(null);
  const [linkTypeFilter, setLinkTypeFilter] = useState<SelectOption | null>(
    null,
  );
  const [docFilter, setDocFilter] = useState("");
  const [minScoreFilter, setMinScoreFilter] = useState("");
  const [maxScoreFilter, setMaxScoreFilter] = useState("");
  const [scoreSortOrder, setScoreSortOrder] = useState<"desc" | "asc">(
    "desc",
  );

  const nameOptions = useMemo(() => {
    const uniqueNames = Array.from(
      new Set(nodes.map((n) => n.name).filter(Boolean)),
    );
    return uniqueNames.sort().map((name) => ({ value: name!, label: name! }));
  }, [nodes]);

  const idOptions = useMemo(() => {
    const uniqueIds = Array.from(new Set(nodes.map((n) => n.id)));
    return uniqueIds.sort().map((id) => ({ value: id, label: id }));
  }, [nodes]);

  const typeOptions = useMemo(() => {
    const uniqueTypes = Array.from(new Set(nodes.map((n) => n.type)));
    return uniqueTypes.sort().map((type) => ({ value: type, label: type }));
  }, [nodes]);

  const taxonOptions = useMemo(() => {
    const uniqueTaxons = Array.from(
      new Set(nodes.map((n) => n.taxon).filter(Boolean)),
    );
    return uniqueTaxons
      .sort()
      .map((taxon) => ({ value: taxon!, label: taxon! }));
  }, [nodes]);

  const sourceOptions = useMemo(() => {
    const uniqueSources = Array.from(
      new Set(
        links.map((link) => {
          const sourceNode = nodes.find((n) => n.id === link.source);
          return sourceNode?.name || link.source;
        }),
      ),
    );
    return uniqueSources
      .sort()
      .map((source) => ({ value: source, label: source }));
  }, [nodes, links]);

  const targetOptions = useMemo(() => {
    const uniqueTargets = Array.from(
      new Set(
        links.map((link) => {
          const targetNode = nodes.find((n) => n.id === link.target);
          return targetNode?.name || link.target;
        }),
      ),
    );
    return uniqueTargets
      .sort()
      .map((target) => ({ value: target, label: target }));
  }, [nodes, links]);

  const linkTypeOptions = useMemo(() => {
    const uniqueTypes = Array.from(new Set(links.map((l) => l.type)));
    return uniqueTypes.sort().map((type) => ({ value: type, label: type }));
  }, [links]);

  const selectStyles = {
    control: (base: Record<string, unknown>) => ({
      ...base,
      minHeight: "42px",
      fontSize: "15px",
    }),
    menuPortal: (base: Record<string, unknown>) => ({
      ...base,
      zIndex: 9999,
    }),
    menu: (base: Record<string, unknown>) => ({
      ...base,
      fontSize: "15px",
      minWidth: "100%",
      width: "max-content",
    }),
    option: (base: Record<string, unknown>) => ({
      ...base,
      padding: "10px 12px",
      whiteSpace: "nowrap",
    }),
  };

  const filteredNodes = nodes.filter((node) => {
    const matchesName = nameFilter ? node.name === nameFilter.value : true;
    const matchesId = idFilter ? node.id === idFilter.value : true;
    const matchesType = typeFilter ? node.type === typeFilter.value : true;
    const matchesTaxon = taxonFilter ? node.taxon === taxonFilter.value : true;

    return matchesName && matchesId && matchesType && matchesTaxon;
  });

  // Confidence score range, parsed once and reused for both filtering links
  // and restricting which docs are shown within each link.
  const minScore = minScoreFilter !== "" ? parseFloat(minScoreFilter) : null;
  const maxScore = maxScoreFilter !== "" ? parseFloat(maxScoreFilter) : null;
  const docInScoreRange = (doc: { score: number }) => {
    if (minScore === null && maxScore === null) return true;
    const aboveMin = minScore === null || doc.score >= minScore;
    const belowMax = maxScore === null || doc.score <= maxScore;
    return aboveMin && belowMax;
  };

  // Filter links, and restrict each link's docs to those matching the doc ID
  // / score filters so the table only displays docs that actually matched.
  const filteredLinks = links
    .map((link) => {
      const filteredDocs = (link.docs ?? []).filter(
        (doc) =>
          doc.doc_id.toLowerCase().includes(docFilter.toLowerCase()) &&
          docInScoreRange(doc),
      );
      return { ...link, docs: filteredDocs };
    })
    .filter((link) => {
      const sourceNode = nodes.find((n) => n.id === link.source);
      const targetNode = nodes.find((n) => n.id === link.target);
      const sourceName = sourceNode?.name || link.source;
      const targetName = targetNode?.name || link.target;

      const matchesSource = sourceFilter
        ? sourceName === sourceFilter.value
        : true;
      const matchesTarget = targetFilter
        ? targetName === targetFilter.value
        : true;
      const matchesType = linkTypeFilter
        ? link.type === linkTypeFilter.value
        : true;
      const matchesDocOrScore =
        docFilter === "" && minScore === null && maxScore === null
          ? true
          : link.docs.length > 0;

      return matchesSource && matchesTarget && matchesType && matchesDocOrScore;
    });

  const exportNodesToCSV = () => {
    downloadCSV(nodesToCSV(nodes), "network_entities.csv");
  };

  // Export links to CSV (one row per relation; doc ids sampled/capped per
  // row so no cell can blow past Excel's per-cell character limit)
  const exportLinksToCSV = () => {
    downloadCSV(linksToCSV(links, nodes), "network_relations.csv");
  };

  // Export links to CSV as one row per supporting document, for when a
  // relation has too many documents to summarize in a single cell (e.g. a
  // mega-hub node like "Neoplasms") and the user wants every doc id.
  const exportLinksDocsToCSV = () => {
    downloadCSV(linksToDocsCSV(links, nodes), "network_relations_documents.csv");
  };

  return (
    <div className="h-full flex flex-col">
      <div className="flex border-b border-gray-200 bg-white sticky top-0">
        <div className="flex-1 flex">
          <button
            onClick={() => setActiveTab("nodes")}
            className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "nodes"
                ? "border-blue-500 text-blue-600 bg-blue-50"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            Entities ({filteredNodes.length})
          </button>
          <button
            onClick={() => setActiveTab("links")}
            className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "links"
                ? "border-blue-500 text-blue-600 bg-blue-50"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            Relations ({filteredLinks.length})
          </button>
        </div>

        <div className="flex items-center gap-2 px-4">
          <button
            onClick={
              activeTab === "nodes" ? exportNodesToCSV : exportLinksToCSV
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1"
            title={`Export ${activeTab === "nodes" ? "entities" : "relations"} to CSV`}
          >
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            Export CSV
          </button>
          {activeTab === "links" && (
            <button
              onClick={exportLinksDocsToCSV}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1"
              title="Export every supporting document as its own row (use this if a relation has too many documents to fit in one CSV cell)"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
              Export documents (full)
            </button>
          )}
        </div>
      </div>

      {activeTab === "nodes" && (
        <div className="bg-white border-b border-gray-200 p-4">
          <div className="grid grid-cols-4 gap-4">
            <Select
              instanceId="nodes-name-filter"
              isClearable
              placeholder="Name filter..."
              value={nameFilter}
              onChange={(option) => setNameFilter(option)}
              options={nameOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
            <Select
              instanceId="nodes-id-filter"
              isClearable
              placeholder="ID filter..."
              value={idFilter}
              onChange={(option) => setIdFilter(option)}
              options={idOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
            <Select
              instanceId="nodes-type-filter"
              isClearable
              placeholder="Type filter..."
              value={typeFilter}
              onChange={(option) => setTypeFilter(option)}
              options={typeOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
            <Select
              instanceId="nodes-taxon-filter"
              isClearable
              placeholder="Taxon filter..."
              value={taxonFilter}
              onChange={(option) => setTaxonFilter(option)}
              options={taxonOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
          </div>
        </div>
      )}

      {activeTab === "links" && (
        <div className="bg-white border-b border-gray-200 p-4 space-y-4">
          <div className="grid grid-cols-3 gap-4">
            <Select
              instanceId="links-source-filter"
              isClearable
              placeholder="Source filter..."
              value={sourceFilter}
              onChange={(option) => setSourceFilter(option)}
              options={sourceOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
            <Select
              instanceId="links-target-filter"
              isClearable
              placeholder="Target filter..."
              value={targetFilter}
              onChange={(option) => setTargetFilter(option)}
              options={targetOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
            <Select
              instanceId="links-type-filter"
              isClearable
              placeholder="Type filter..."
              value={linkTypeFilter}
              onChange={(option) => setLinkTypeFilter(option)}
              options={linkTypeOptions}
              classNamePrefix="select"
              className="text-base"
              menuPortalTarget={isMounted ? document.body : null}
              styles={selectStyles}
            />
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="relative">
              <input
                type="text"
                placeholder="Doc ID filter..."
                value={docFilter}
                onChange={(e) => setDocFilter(e.target.value)}
                className="w-full h-[42px] px-3 py-2 pr-8 border border-gray-300 rounded-md text-base focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              {docFilter && (
                <button
                  onClick={() => setDocFilter("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  aria-label="Clear filter"
                >
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              )}
            </div>
            <div className="col-span-2 flex items-center gap-2">
              <span className="shrink-0 text-sm text-gray-500">
                Confidence score
              </span>
              <input
                type="number"
                step="0.001"
                min="0"
                max="1"
                placeholder="Min"
                value={minScoreFilter}
                onChange={(e) => setMinScoreFilter(e.target.value)}
                className="w-24 h-[42px] px-3 py-2 border border-gray-300 rounded-md text-base focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <span className="text-gray-400">–</span>
              <input
                type="number"
                step="0.001"
                min="0"
                max="1"
                placeholder="Max"
                value={maxScoreFilter}
                onChange={(e) => setMaxScoreFilter(e.target.value)}
                className="w-24 h-[42px] px-3 py-2 border border-gray-300 rounded-md text-base focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              {(minScoreFilter || maxScoreFilter) && (
                <button
                  onClick={() => {
                    setMinScoreFilter("");
                    setMaxScoreFilter("");
                  }}
                  className="text-gray-400 hover:text-gray-600 shrink-0"
                  aria-label="Clear score filter"
                >
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === "nodes" && (
          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="w-full table-fixed divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="w-[18%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Name
                  </th>
                  <th className="w-[10%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Symbol
                  </th>
                  <th className="w-[16%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    ID
                  </th>
                  <th className="w-[10%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Type
                  </th>
                  <th className="w-[12%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Taxon
                  </th>
                  <th className="w-[20%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Aliases
                  </th>
                  <th className="w-[14%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    UniProt
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredNodes.map((node) => (
                  <tr
                    key={node.id}
                    className={`hover:bg-gray-50 cursor-pointer ${
                      selectedNode?.id === node.id
                        ? "bg-blue-50 border-l-4 border-blue-500"
                        : ""
                    }`}
                    onClick={() => onNodeSelect?.(node)}
                  >
                    <td className="px-3 py-2 text-sm font-medium text-gray-900">
                      <div className="break-words">{node.name || "-"}</div>
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-500">
                      <div className="break-words">{node.symbol || "-"}</div>
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-500">
                      <div className="break-all">
                        {(() => {
                          if (node.type?.toLowerCase() === "gene" && node.id) {
                            return (
                              <a
                                href={`https://www.ncbi.nlm.nih.gov/gene/${node.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 hover:text-blue-800 underline"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {node.id}
                              </a>
                            );
                          }
                          if (node.id && node.id.startsWith("MESH:")) {
                            return (
                              <a
                                href={`https://meshb.nlm.nih.gov/record/ui?ui=${
                                  node.id.split(":")[1]
                                }`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 hover:text-blue-800 underline"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {node.id}
                              </a>
                            );
                          }
                          return node.id || "-";
                        })()}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-500">
                      <div className="break-words">
                        {(() => {
                          const colors = getNodeTailwindColor(node.type);
                          return (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${colors.bg} ${colors.text}`}
                            >
                              {node.type}
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-500">
                      <div className="break-words">{node.taxon || "-"}</div>
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-500">
                      <div
                        className="break-words"
                        title={node.aliases?.join(", ")}
                      >
                        {node.aliases && node.aliases.length > 0 ? (
                          <>
                            {(expandedAliases.has(node.id)
                              ? node.aliases
                              : node.aliases.slice(0, 3)
                            ).join(", ")}
                            {node.aliases.length > 3 && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedAliases((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(node.id)) {
                                      next.delete(node.id);
                                    } else {
                                      next.add(node.id);
                                    }
                                    return next;
                                  });
                                }}
                                className="ml-1 text-blue-600 hover:text-blue-800 hover:underline"
                              >
                                {expandedAliases.has(node.id)
                                  ? "Show less"
                                  : `+${node.aliases.length - 3} more`}
                              </button>
                            )}
                          </>
                        ) : (
                          "-"
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-500">
                      <div className="break-all">
                        {node.uniprot_id ? (
                          <a
                            href={`https://www.uniprot.org/uniprotkb/${node.uniprot_id}/entry`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:text-blue-800 underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {node.uniprot_id}
                          </a>
                        ) : (
                          "-"
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === "links" && (
          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="w-full table-fixed divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="w-[24%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Source
                  </th>
                  <th className="w-[24%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Target
                  </th>
                  <th className="w-[26%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Type
                  </th>
                  <th className="w-[26%] px-3 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    <button
                      type="button"
                      onClick={() =>
                        setScoreSortOrder((prev) =>
                          prev === "desc" ? "asc" : "desc",
                        )
                      }
                      className="inline-flex items-center gap-1 hover:text-gray-700"
                      title={`Sort by confidence score (${
                        scoreSortOrder === "desc" ? "descending" : "ascending"
                      })`}
                    >
                      PubMed Article ID
                      <span aria-hidden="true">
                        {scoreSortOrder === "desc" ? "▼" : "▲"}
                      </span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredLinks.map((link, index) => {
                  const sourceNode = nodes.find((n) => n.id === link.source);
                  const targetNode = nodes.find((n) => n.id === link.target);

                  return (
                    <tr
                      key={`${link.source}-${link.target}-${index}`}
                      className={`hover:bg-gray-50 cursor-pointer ${
                        selectedEdge?.id === link.id
                          ? "bg-blue-50 border-l-4 border-blue-500"
                          : ""
                      }`}
                      onClick={() => onEdgeSelect?.(link)}
                    >
                      <td className="px-3 py-2 text-sm text-gray-900">
                        <div className="font-medium break-words">
                          {sourceNode?.name || link.source}
                        </div>
                        <div className="text-xs text-gray-500 break-words">
                          {sourceNode?.type}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-900">
                        <div className="font-medium break-words">
                          {targetNode?.name || link.target}
                        </div>
                        <div className="text-xs text-gray-500 break-words">
                          {targetNode?.type}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-500">
                        <span
                          className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium text-white break-words max-w-full"
                          style={{ backgroundColor: getEdgeColor(link.type) }}
                        >
                          {link.type}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-sm text-gray-500">
                        {link.docs && link.docs.length > 0 ? (
                          <div className="space-y-1">
                            {(() => {
                              const visibleCount =
                                expandedLinks.get(link.id) || 3;
                              const remainingCount =
                                link.docs.length - visibleCount;

                              return (
                                <>
                                  {[...link.docs]
                                    .sort((a, b) =>
                                      scoreSortOrder === "desc"
                                        ? b.score - a.score
                                        : a.score - b.score,
                                    )
                                    .slice(0, visibleCount)
                                    .map((doc, docIndex) => (
                                      <div
                                        key={docIndex}
                                        className="text-xs break-all"
                                      >
                                        <a
                                          href={`https://pubmed.ncbi.nlm.nih.gov/${doc.doc_id}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="font-mono text-blue-600 hover:text-blue-800 underline"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          {doc.doc_id}
                                        </a>
                                        <span className="ml-2 text-gray-400">
                                          (score: {doc.score.toFixed(3)})
                                        </span>
                                      </div>
                                    ))}
                                  {remainingCount > 0 && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedLinks((prev) => {
                                          const newMap = new Map(prev);
                                          const currentCount =
                                            newMap.get(link.id) || 3;
                                          newMap.set(link.id, currentCount + 5);
                                          return newMap;
                                        });
                                      }}
                                      className="text-xs text-blue-600 hover:text-blue-800 hover:underline mt-1"
                                    >
                                      Show more ({remainingCount} left)
                                    </button>
                                  )}
                                  {visibleCount > 3 && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedLinks((prev) => {
                                          const newMap = new Map(prev);
                                          newMap.delete(link.id);
                                          return newMap;
                                        });
                                      }}
                                      className="text-xs text-blue-600 hover:text-blue-800 hover:underline mt-1"
                                    >
                                      Show less
                                    </button>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
