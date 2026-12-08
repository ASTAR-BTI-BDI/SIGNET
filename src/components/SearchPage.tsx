"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Select from "react-select";
import * as Popover from "@radix-ui/react-popover";
import type { NodeSearchResult } from "@/types";
import { getNodeTailwindColor } from "@/lib/nodeStyles";

interface SearchPageProps {
  initialQuery?: string;
  searchResults?: NodeSearchResult[];
  totalResults?: number;
  hasMore?: boolean;
  currentPage?: number;
  limit?: number;
  availableSpecies?: string[];
  selectedSpecies?: string[];
  availableNodeTypes?: string[];
  selectedNodeTypes?: string[];
  error?: string;
}

export function SearchPage({
  initialQuery = "",
  searchResults = [],
  totalResults = 0,
  hasMore = false,
  currentPage = 1,
  limit = 50,
  availableSpecies = [],
  selectedSpecies = [],
  availableNodeTypes = [],
  selectedNodeTypes = [],
  error,
}: SearchPageProps) {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState<string>(initialQuery);
  const [isSearching, setIsSearching] = useState(false);
  const [speciesFilter, setSpeciesFilter] = useState<string[]>(selectedSpecies);
  const [nodeTypeFilter, setNodeTypeFilter] =
    useState<string[]>(selectedNodeTypes);
  const [isMounted, setIsMounted] = useState(false);
  const [expandedAliases, setExpandedAliases] = useState<Set<string>>(
    new Set(),
  );

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const activeFilterCount = speciesFilter.length + nodeTypeFilter.length;

  useEffect(() => {
    setIsSearching(false);
    setExpandedAliases(new Set());
  }, [searchResults, initialQuery]);

  useEffect(() => {
    setSearchTerm(initialQuery);
    setSpeciesFilter(selectedSpecies);
    setNodeTypeFilter(selectedNodeTypes);
  }, [initialQuery, selectedSpecies, selectedNodeTypes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;

    setIsSearching(true);
    const params = new URLSearchParams();
    params.set("q", searchTerm.trim());
    params.set("page", "1");
    if (speciesFilter.length > 0) {
      speciesFilter.forEach((species) => params.append("species", species));
    }
    if (nodeTypeFilter.length > 0) {
      nodeTypeFilter.forEach((nodeType) => params.append("nodeType", nodeType));
    }

    router.push(`/search?${params.toString()}`);
  };

  const handlePageChange = (page: number) => {
    const params = new URLSearchParams();
    params.set("q", searchTerm.trim());
    params.set("page", page.toString());
    if (speciesFilter.length > 0) {
      speciesFilter.forEach((species) => params.append("species", species));
    }
    if (nodeTypeFilter.length > 0) {
      nodeTypeFilter.forEach((nodeType) => params.append("nodeType", nodeType));
    }
    router.push(`/search?${params.toString()}`);
  };

  const handleNodeClick = (node: NodeSearchResult) => {
    const nodeIdentifier = node.id;
    router.push(`/?query=${encodeURIComponent(nodeIdentifier)}&limit=10`);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-slate-50 flex flex-col">
      <div className="flex-1 px-6 py-8">
        <div className="max-w-6xl mx-auto">
          <div className="bg-white rounded-2xl shadow-lg border border-slate-200/60 p-8 mb-8 backdrop-blur-sm">
            <div className="mb-6">
              <h1 className="text-2xl font-bold text-slate-800 mb-2">
                Search SIGNET
              </h1>
              <p className="text-slate-600">
                Search for genes, chemicals, and diseases by name or ID
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="flex gap-3 items-center">
                <div className="flex-1">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full border-2 border-slate-200 rounded-xl px-5 py-3.5 text-base focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all"
                    placeholder="Enter entity name or ID (e.g., TP53, caffeine, 7157, MESH:C017251...)"
                    disabled={isSearching}
                  />
                </div>

                {(availableSpecies.length > 0 ||
                  availableNodeTypes.length > 0) && (
                  <Popover.Root>
                    <Popover.Trigger asChild>
                      <button
                        type="button"
                        className="relative h-[52px] px-5 bg-white border-2 border-slate-200 rounded-xl hover:bg-slate-50 hover:border-blue-300 transition-all flex items-center gap-2 shadow-sm"
                      >
                        <svg
                          className="w-5 h-5 text-slate-600"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                          />
                        </svg>
                        <span className="text-slate-700 font-medium">
                          Filters
                        </span>
                        {activeFilterCount > 0 && (
                          <span className="absolute -top-2 -right-2 inline-flex items-center justify-center w-6 h-6 text-xs font-bold text-white bg-gradient-to-br from-blue-500 to-blue-600 rounded-full shadow-md">
                            {activeFilterCount}
                          </span>
                        )}
                      </button>
                    </Popover.Trigger>

                    <Popover.Portal>
                      <Popover.Content
                        className="bg-white rounded-2xl shadow-xl border border-slate-200 p-6 w-[500px] max-h-[600px] overflow-y-auto z-50"
                        sideOffset={8}
                        align="end"
                      >
                        <div className="space-y-5">
                          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                            <h3 className="font-bold text-slate-800 text-lg">
                              Filters
                            </h3>
                            {activeFilterCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSpeciesFilter([]);
                                  setNodeTypeFilter([]);
                                }}
                                className="text-sm text-red-600 hover:text-red-700 font-medium hover:underline"
                              >
                                Clear All
                              </button>
                            )}
                          </div>

                          {availableSpecies.length > 0 && (
                            <div>
                              <label className="font-semibold mb-2 block text-slate-700">
                                Species
                                {speciesFilter.length > 0 && (
                                  <span className="ml-2 text-sm text-slate-500 font-normal">
                                    ({speciesFilter.length} selected)
                                  </span>
                                )}
                              </label>
                              <Select
                                instanceId="search-page-species"
                                isMulti
                                value={speciesFilter.map((species) => ({
                                  value: species,
                                  label: species,
                                }))}
                                onChange={(selectedOptions) => {
                                  const values = selectedOptions
                                    ? selectedOptions.map(
                                        (option) => option.value,
                                      )
                                    : [];
                                  setSpeciesFilter(values);
                                }}
                                options={availableSpecies.map((species) => ({
                                  value: species,
                                  label: species,
                                }))}
                                placeholder="All species..."
                                classNamePrefix="select"
                                isClearable
                                isSearchable
                                menuPortalTarget={
                                  isMounted ? document.body : null
                                }
                                styles={{
                                  menuPortal: (base) => ({
                                    ...base,
                                    zIndex: 100,
                                  }),
                                  control: (base) => ({
                                    ...base,
                                    borderRadius: "12px",
                                    borderWidth: "2px",
                                    borderColor: "#e2e8f0",
                                  }),
                                  menu: (base) => ({
                                    ...base,
                                    borderRadius: "12px",
                                  }),
                                }}
                              />
                            </div>
                          )}

                          {availableNodeTypes.length > 0 && (
                            <div>
                              <label className="font-semibold mb-2 block text-slate-700">
                                Entity Type
                                {nodeTypeFilter.length > 0 && (
                                  <span className="ml-2 text-sm text-slate-500 font-normal">
                                    ({nodeTypeFilter.length} selected)
                                  </span>
                                )}
                              </label>
                              <Select
                                instanceId="search-page-node-types"
                                isMulti
                                value={nodeTypeFilter.map((nodeType) => ({
                                  value: nodeType,
                                  label: nodeType,
                                }))}
                                onChange={(selectedOptions) => {
                                  const values = selectedOptions
                                    ? selectedOptions.map(
                                        (option) => option.value,
                                      )
                                    : [];
                                  setNodeTypeFilter(values);
                                }}
                                options={availableNodeTypes.map((nodeType) => ({
                                  value: nodeType,
                                  label: nodeType,
                                }))}
                                placeholder="All entity types..."
                                classNamePrefix="select"
                                isClearable
                                isSearchable
                                menuPortalTarget={
                                  isMounted ? document.body : null
                                }
                                styles={{
                                  menuPortal: (base) => ({
                                    ...base,
                                    zIndex: 100,
                                  }),
                                  control: (base) => ({
                                    ...base,
                                    borderRadius: "12px",
                                    borderWidth: "2px",
                                    borderColor: "#e2e8f0",
                                  }),
                                  menu: (base) => ({
                                    ...base,
                                    borderRadius: "12px",
                                  }),
                                }}
                              />
                            </div>
                          )}
                        </div>

                        <Popover.Arrow className="fill-white" />
                      </Popover.Content>
                    </Popover.Portal>
                  </Popover.Root>
                )}

                <button
                  type="submit"
                  disabled={isSearching || !searchTerm.trim()}
                  className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-9 py-3.5 rounded-xl font-semibold hover:from-blue-700 hover:to-blue-800 disabled:from-gray-400 disabled:to-gray-500 disabled:cursor-not-allowed transition-all shadow-md shadow-blue-200 hover:shadow-lg hover:shadow-blue-300"
                >
                  {isSearching ? "Searching..." : "Search"}
                </button>
              </div>
            </form>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-8 mb-8 text-center">
              <div className="text-red-500 text-5xl mb-4">⚠️</div>
              <h3 className="text-xl font-bold text-red-800 mb-2">
                Connection Error
              </h3>
              <p className="text-red-600 max-w-md mx-auto">{error}</p>
            </div>
          )}

          {!error && searchResults.length > 0 && (
            <div className="bg-white rounded-2xl shadow-lg border border-slate-200/60 overflow-hidden backdrop-blur-sm">
              <div className="p-6 border-b border-slate-100">
                <div className="flex justify-between items-center">
                  <h2 className="text-2xl font-bold text-slate-800">
                    Search Results
                  </h2>
                  <span className="text-slate-600 font-medium">
                    {totalResults} result{totalResults !== 1 ? "s" : ""} found
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gradient-to-r from-slate-50 to-blue-50/50 border-b border-slate-200">
                    <tr>
                      <th className="text-left py-4 px-6 font-semibold text-slate-700">
                        Name
                      </th>
                      <th className="text-left py-4 px-4 font-semibold text-slate-700">
                        Symbol
                      </th>
                      <th className="text-left py-4 px-4 font-semibold text-slate-700">
                        ID
                      </th>
                      <th className="text-left py-4 px-4 font-semibold text-slate-700">
                        Type
                      </th>

                      <th className="text-left py-4 px-4 font-semibold text-slate-700 w-60">
                        Taxon
                      </th>
                      <th className="text-left py-4 px-4 font-semibold text-slate-700 w-64">
                        Aliases
                      </th>
                      <th className="text-center py-4 px-4 font-semibold text-slate-700 w-24">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {searchResults.map((node, index) => (
                      <tr
                        key={`${node.id}-${index}`}
                        className="hover:bg-blue-50/50 transition-colors group"
                      >
                        <td className="py-5 px-6">
                          <div className="font-semibold text-slate-800 text-base">
                            {node.name}
                          </div>
                        </td>
                        <td className="py-5 px-4">
                          <div className="text-sm text-slate-600">
                            {node.symbol || (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                        <td className="py-5 px-4">
                          <div className="font-medium text-slate-600 text-sm">
                            {(() => {
                              if (
                                node.type?.toLowerCase() === "gene" &&
                                node.id
                              ) {
                                return (
                                  <a
                                    href={`https://www.ncbi.nlm.nih.gov/gene/${node.id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 hover:text-blue-800 underline"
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
                                  >
                                    {node.id}
                                  </a>
                                );
                              }
                              return node.id || "-";
                            })()}
                          </div>
                        </td>

                        <td className="py-5 px-4">
                          <span
                            className={`inline-flex px-3 py-1.5 rounded-full text-sm font-semibold ${
                              getNodeTailwindColor(node.type).bg
                            } ${getNodeTailwindColor(node.type).text}`}
                          >
                            {node.type}
                          </span>
                        </td>

                        <td className="py-5 px-4">
                          {node.taxon ? (
                            <span className="inline-flex px-3 py-1.5 rounded-full text-sm font-medium bg-slate-100 text-slate-700">
                              {node.taxon}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-sm">—</span>
                          )}
                        </td>
                        <td className="py-5 px-4">
                          <div
                            className="text-sm text-slate-600 max-w-xs"
                            title={node.aliases?.join(", ")}
                          >
                            {node.aliases && node.aliases.length > 0 ? (
                              <>
                                {(expandedAliases.has(`${node.id}-${index}`)
                                  ? node.aliases
                                  : node.aliases.slice(0, 3)
                                ).join(", ")}
                                {node.aliases.length > 3 && (
                                  <button
                                    onClick={() => {
                                      setExpandedAliases((prev) => {
                                        const next = new Set(prev);
                                        const key = `${node.id}-${index}`;
                                        if (next.has(key)) {
                                          next.delete(key);
                                        } else {
                                          next.add(key);
                                        }
                                        return next;
                                      });
                                    }}
                                    className="ml-1 text-blue-600 hover:text-blue-800 hover:underline"
                                  >
                                    {expandedAliases.has(`${node.id}-${index}`)
                                      ? "Show less"
                                      : `+${node.aliases.length - 3} more`}
                                  </button>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                        <td className="py-5 px-4 text-center">
                          <button
                            onClick={() => handleNodeClick(node)}
                            className="flex cursor-pointer items-center justify-center text-slate-400 hover:text-blue-600 transition-colors p-2.5 rounded-xl hover:bg-blue-100"
                            title="View network"
                          >
                            <svg
                              className="w-5 h-5 transform hover:translate-x-1 transition-transform"
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M13 7l5 5m0 0l-5 5m5-5H6"
                              />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalResults > limit && (
                <div className="px-6 py-5 border-t border-slate-100 flex items-center justify-between bg-slate-50/50">
                  <div className="text-sm text-slate-600 font-medium">
                    Showing {(currentPage - 1) * limit + 1} to{" "}
                    {Math.min(currentPage * limit, totalResults)} of{" "}
                    {totalResults} results
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handlePageChange(currentPage - 1)}
                      disabled={currentPage <= 1}
                      className="px-4 py-2 text-sm font-semibold text-slate-600 bg-white border-2 border-slate-200 rounded-lg hover:bg-slate-50 hover:border-blue-300 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed disabled:border-slate-200 transition-all"
                    >
                      Previous
                    </button>

                    <div className="flex items-center gap-1.5">
                      {Array.from(
                        {
                          length: Math.min(5, Math.ceil(totalResults / limit)),
                        },
                        (_, i) => {
                          const totalPages = Math.ceil(totalResults / limit);
                          let pageNum;

                          if (totalPages <= 5) {
                            pageNum = i + 1;
                          } else if (currentPage <= 3) {
                            pageNum = i + 1;
                          } else if (currentPage >= totalPages - 2) {
                            pageNum = totalPages - 4 + i;
                          } else {
                            pageNum = currentPage - 2 + i;
                          }

                          return (
                            <button
                              key={pageNum}
                              onClick={() => handlePageChange(pageNum)}
                              className={`px-4 py-2 text-sm font-semibold rounded-lg transition-all ${
                                pageNum === currentPage
                                  ? "bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-md shadow-blue-200"
                                  : "text-slate-600 bg-white border-2 border-slate-200 hover:bg-slate-50 hover:border-blue-300"
                              }`}
                            >
                              {pageNum}
                            </button>
                          );
                        },
                      )}
                    </div>

                    <button
                      onClick={() => handlePageChange(currentPage + 1)}
                      disabled={!hasMore}
                      className="px-4 py-2 text-sm font-semibold text-slate-600 bg-white border-2 border-slate-200 rounded-lg hover:bg-slate-50 hover:border-blue-300 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed disabled:border-slate-200 transition-all"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {initialQuery && searchResults.length === 0 && (
            <div className="bg-white rounded-2xl shadow-lg border border-slate-200/60 p-12 text-center backdrop-blur-sm">
              <div className="text-slate-300 text-7xl mb-5">🔍</div>
              <h3 className="text-2xl font-bold text-slate-800 mb-3">
                No results found
              </h3>
              <p className="text-slate-600 mb-4 text-lg">
                We couldn&apos;t find any entities matching &quot;{initialQuery}
                &quot;
              </p>
              <p className="text-sm text-slate-500">
                Try searching with different keywords or check your spelling
              </p>
            </div>
          )}

          {!initialQuery && (
            <div className="bg-white rounded-2xl shadow-lg border border-slate-200/60 p-8 backdrop-blur-sm">
              <h3 className="text-2xl font-bold text-slate-800 mb-6">
                Search Tips
              </h3>
              <ul className="space-y-3 text-slate-600">
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-1 text-xl">•</span>
                  <span className="text-base">
                    Search by gene names or IDs (e.g., &quot;TP53&quot;,
                    &quot;BRCA1&quot;, &quot;insulin&quot;, &quot;7157&quot;)
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-1 text-xl">•</span>
                  <span className="text-base">
                    Search by chemical names or IDs (e.g., &quot;caffeine&quot;,
                    &quot;aspirin&quot;, &quot;glucose&quot;,
                    &quot;MESH:C017251&quot;)
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-1 text-xl">•</span>
                  <span className="text-base">
                    Use partial matches - you don&apos;t need the exact name
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-1 text-xl">•</span>
                  <span className="text-base">
                    Click on any result to explore its network relations
                  </span>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
