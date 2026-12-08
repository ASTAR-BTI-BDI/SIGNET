"use client";

import React, {
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import type { D3GraphData, NodeSearchResult, EdgeData } from "@/types";
import NetworkGraph from "./NetworkGraph";
import DataTables from "./DataTables";
import ExpandNodeFilterModal, {
  type ExpandFilters,
} from "./ExpandNodeFilterModal";
import { expandNode } from "@/app/actions/expandNode";
import { toast } from "sonner";

type NodeType = {
  id: string;
  name?: string;
  type?: string;
  taxon?: string;
  symbol?: string;
  aliases?: string[];
  uniprot_id?: string;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
};

type LinkType = {
  id: string;
  source: string | NodeType;
  target: string | NodeType;
  type?: string;
  docs: { doc_id: string; score: number }[];
};

interface NetworkVisualizationProps {
  data: D3GraphData;
  limit?: number;
  speciesFilter?: string[];
  nodeTypesFilter?: string[];
  minScoreFilter?: number;
  maxScoreFilter?: number;
  queriedNodeIds?: string[];
  availableSpecies?: string[];
  availableNodeTypes?: string[];
  error?: string;
}

export default function NetworkVisualization({
  data: initialData,
  limit = 10,
  speciesFilter,
  nodeTypesFilter,
  minScoreFilter,
  maxScoreFilter,
  queriedNodeIds,
  availableSpecies = [],
  availableNodeTypes = [],
  error,
}: NetworkVisualizationProps) {
  const [data, setData] = useState<D3GraphData>(initialData);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<NodeSearchResult | null>(
    null,
  );
  const [selectedEdge, setSelectedEdge] = useState<EdgeData | null>(null);
  const [isExpanding, setIsExpanding] = useState(false);
  const [expandingNodeName, setExpandingNodeName] = useState<string | null>(
    null,
  );
  const [exportGraphFn, setExportGraphFn] = useState<(() => void) | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [expandFilterTarget, setExpandFilterTarget] = useState<NodeType | null>(
    null,
  );

  // Tracks exactly which node/link ids each node's expansion introduced, so
  // collapsing that node later can undo just that batch.
  const expansionMapRef = useRef<
    Map<string, { nodeIds: string[]; linkIds: string[] }>
  >(new Map());

  // Tracks the filters each expanded node was expanded with, so the
  // "filtered connections" summary can be computed against the same
  // filters that were actually used to fetch that node's neighbors
  // (which may differ from the central query's filters).
  const [expandedNodeFilters, setExpandedNodeFilters] = useState<
    Record<string, ExpandFilters>
  >({});

  useEffect(() => {
    setData(initialData);
    setExpandedNodes(new Set());
    setSelectedNode(null);
    setSelectedEdge(null);
    setIsFullscreen(false);
    expansionMapRef.current.clear();
    setExpandedNodeFilters({});
  }, [initialData]);

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  const centralFilters = useMemo<ExpandFilters>(
    () => ({
      limit,
      species: speciesFilter,
      nodeTypes: nodeTypesFilter,
      minScore: minScoreFilter,
      maxScore: maxScoreFilter,
    }),
    [
      limit,
      speciesFilter,
      nodeTypesFilter,
      minScoreFilter,
      maxScoreFilter,
    ],
  );

  const handleNodeExpand = useCallback(
    async (node: NodeType, filters: ExpandFilters) => {
      if (isExpanding) {
        toast.warning(
          "Please wait for the current entity expansion to complete",
        );
        return;
      }

      if (expandedNodes.has(node.id)) {
        toast.info(`Entity ${node.name} is already expanded`);
        return;
      }

      setIsExpanding(true);
      setExpandingNodeName(node.name || node.id || "");
      try {
        const nodeId = node.id;
        const expandedData = await expandNode(
          nodeId,
          filters.limit,
          filters.species,
          filters.nodeTypes,
          filters.minScore,
          filters.maxScore,
        );

        const existingNodeIds = new Set(data.nodes.map((n) => n.id));
        const newNodes = expandedData.nodes.filter(
          (n) => !existingNodeIds.has(n.id),
        );

        const existingLinkIds = new Set(data.links.map((l) => l.id));
        const newLinks = expandedData.links.filter(
          (l) => !existingLinkIds.has(l.id),
        );

        if (newNodes.length === 0 && newLinks.length === 0) {
          toast.info(`No new relations found for entity ${node.name}`);
          return;
        }

        setData({
          nodes: [...data.nodes, ...newNodes],
          links: [...data.links, ...newLinks].toSorted(
            (a, b) => b.docs.length - a.docs.length,
          ),
        });

        // Mark this node as expanded and remember what it introduced, so it
        // can be collapsed later without touching unrelated data
        setExpandedNodes((prev) => new Set([...prev, node.id]));
        expansionMapRef.current.set(node.id, {
          nodeIds: newNodes.map((n) => n.id),
          linkIds: newLinks.map((l) => l.id),
        });
        // Remember the filters this expansion actually used, so the
        // "filtered connections" summary reflects them rather than the
        // central query's filters.
        setExpandedNodeFilters((prev) => ({ ...prev, [node.id]: filters }));
        console.log(
          `Expanded node ${node.name} with ID: ${node.id}, added ${newNodes.length} new nodes and ${newLinks.length} new links`,
        );
      } catch (error) {
        console.error("Error expanding node:", error);
        toast.error("Failed to expand entity. Please check your connection.");
      } finally {
        setIsExpanding(false);
        setExpandingNodeName(null);
      }
    },
    [isExpanding, expandedNodes, data],
  );

  // Opens the filter dialog for a node instead of expanding immediately, so
  // the user can pick a limit/species/node-type/score filter (or reuse
  // the queried central node's filters) before fetching its neighbors.
  const openExpandFilterDialog = useCallback((node: NodeType) => {
    setExpandFilterTarget(node);
  }, []);

  const handleExpandFilterConfirm = useCallback(
    (filters: ExpandFilters) => {
      if (expandFilterTarget) {
        handleNodeExpand(expandFilterTarget, filters);
      }
      setExpandFilterTarget(null);
    },
    [expandFilterTarget, handleNodeExpand],
  );

  const handleNodeCollapse = useCallback(
    (node: NodeType) => {
      const entry = expansionMapRef.current.get(node.id);

      const nextExpandedNodes = new Set(expandedNodes);
      nextExpandedNodes.delete(node.id);

      if (!entry) {
        setExpandedNodes(nextExpandedNodes);
        setExpandedNodeFilters((prev) => {
          const next = { ...prev };
          delete next[node.id];
          return next;
        });
        return;
      }

      const linkIdsToRemove = new Set(entry.linkIds);
      const remainingLinks = data.links.filter(
        (l) => !linkIdsToRemove.has(l.id),
      );

      // Only drop nodes this expansion introduced, and only if nothing else
      // (an unrelated link, the original query, or another still-expanded
      // node) still depends on them
      const degree = new Map<string, number>();
      remainingLinks.forEach((l) => {
        // d3's forceLink() (see NetworkGraph.tsx) mutates rendered links'
        // source/target from plain id strings into the actual node objects
        // in place, so they must be normalized back to ids before being
        // used as map keys — otherwise degree counts silently miss any
        // mutated link and live nodes get misread as degree 0.
        const link = l as unknown as LinkType;
        const sourceId =
          typeof link.source === "string" ? link.source : link.source.id;
        const targetId =
          typeof link.target === "string" ? link.target : link.target.id;
        degree.set(sourceId, (degree.get(sourceId) ?? 0) + 1);
        degree.set(targetId, (degree.get(targetId) ?? 0) + 1);
      });

      const queriedSet = new Set(queriedNodeIds ?? []);
      // Sweep every node currently in the graph, not just the ones this
      // expansion introduced. A node can be introduced by one expansion but
      // kept alive by a link from a different, later expansion (e.g. C
      // introduces X, then D also links to X) — collapsing C leaves X alive
      // via D's link, but collapsing D later must still be able to drop X,
      // even though X isn't in D's own entry.nodeIds and isn't the node
      // being collapsed. Only the originally queried nodes and nodes that
      // are still expanded (and therefore have their own children keeping
      // their degree above zero) are protected.
      const nodeIdsToRemove = new Set(
        data.nodes
          .map((n) => n.id)
          .filter(
            (id) =>
              (degree.get(id) ?? 0) === 0 &&
              !queriedSet.has(id) &&
              !nextExpandedNodes.has(id),
          ),
      );

      setData({
        nodes: data.nodes.filter((n) => !nodeIdsToRemove.has(n.id)),
        links: remainingLinks,
      });
      setExpandedNodes(nextExpandedNodes);
      expansionMapRef.current.delete(node.id);
      setExpandedNodeFilters((prev) => {
        const next = { ...prev };
        delete next[node.id];
        return next;
      });

      if (selectedNode && nodeIdsToRemove.has(selectedNode.id)) {
        setSelectedNode(null);
      }
      if (selectedEdge && linkIdsToRemove.has(selectedEdge.id)) {
        setSelectedEdge(null);
      }

      toast.info(`Collapsed entity ${node.name || node.id}`);
      console.log(`Collapsed entity ${node.name} with ID: ${node.id}`);
    },
    [data, expandedNodes, queriedNodeIds, selectedNode, selectedEdge],
  );

  const handleNodeSelectFromTable = (node: NodeSearchResult) => {
    setSelectedNode(node);
    setSelectedEdge(null);
  };

  const handleEdgeSelectFromTable = (edge: EdgeData) => {
    setSelectedEdge(edge);
    setSelectedNode(null);
  };

  const handleNodeSelectFromGraph = (node: NodeType) => {
    const convertedNode: NodeSearchResult = {
      id: node.id,
      name: node.name || "",
      type: node.type || "",
    };
    if (node.type === "Gene" && node.taxon) {
      convertedNode.taxon = node.taxon;
    }
    if (node.symbol) {
      convertedNode.symbol = node.symbol;
    }
    if (node.aliases) {
      convertedNode.aliases = node.aliases;
    }
    if (node.uniprot_id) {
      convertedNode.uniprot_id = node.uniprot_id;
    }
    setSelectedNode(convertedNode);
    setSelectedEdge(null);
  };

  const handleEdgeSelectFromGraph = (edge: LinkType) => {
    const convertedEdge: EdgeData = {
      id: edge.id,
      source: typeof edge.source === "string" ? edge.source : edge.source.id,
      target: typeof edge.target === "string" ? edge.target : edge.target.id,
      type: edge.type || "",
      docs: edge.docs || [],
    };
    setSelectedEdge(convertedEdge);
    setSelectedNode(null);
  };

  const handleClearNodeSelection = () => {
    setSelectedNode(null);
  };

  const handleClearEdgeSelection = () => {
    setSelectedEdge(null);
  };

  const handleExportReady = useCallback((exportFn: () => void) => {
    setExportGraphFn(() => exportFn);
  }, []);

  const handleExportGraph = () => {
    if (exportGraphFn) {
      exportGraphFn();
    }
  };

  const hasData = data.nodes.length > 0 || data.links.length > 0;

  if (error) {
    return (
      <div className="w-full p-6">
        <div className="bg-red-50 border border-red-200 rounded-2xl p-8 text-center">
          <div className="text-red-500 text-5xl mb-4">⚠️</div>
          <h3 className="text-xl font-bold text-red-800 mb-2">
            Connection Error
          </h3>
          <p className="text-red-600 max-w-md mx-auto">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={isFullscreen ? "fixed inset-0 z-50 bg-white" : ""}>
      <div
        className={
          isFullscreen
            ? "h-screen p-6"
            : "grid grid-cols-1 lg:grid-cols-2 gap-6"
        }
      >
        <div className={isFullscreen ? "h-full" : "lg:top-4 lg:h-[85vh]"}>
          <div className="h-full bg-white rounded-2xl shadow-lg border border-slate-200/60 p-6 backdrop-blur-sm">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-2xl font-bold text-slate-800">
                Network Visualisation
              </h2>
              <div className="flex items-center gap-3">
                {isExpanding && (
                  <div className="flex items-center gap-2 text-sm text-blue-600 font-medium">
                    <svg
                      className="w-4 h-4 animate-spin"
                      viewBox="0 0 24 24"
                      fill="none"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                      />
                    </svg>
                    <span>Expanding entity {expandingNodeName}...</span>
                  </div>
                )}
                {hasData && (
                  <>
                    <button
                      onClick={toggleFullscreen}
                      className="flex items-center gap-2 px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white text-sm font-medium rounded-lg transition-colors shadow-sm"
                      title={
                        isFullscreen ? "Exit fullscreen" : "Enter fullscreen"
                      }
                    >
                      {isFullscreen ? (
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
                      ) : (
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
                            d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                          />
                        </svg>
                      )}
                      {isFullscreen ? "Exit" : "Fullscreen"}
                    </button>
                    <button
                      onClick={handleExportGraph}
                      className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors shadow-sm"
                      title="Export graph as PNG image"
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
                          d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                        />
                      </svg>
                      Export PNG
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="h-[calc(100%-4rem)] rounded-xl border border-slate-100 relative">
              {hasData ? (
                <NetworkGraph
                  data={data}
                  selectedNode={selectedNode}
                  selectedEdge={selectedEdge}
                  onNodeSelect={handleNodeSelectFromGraph}
                  onEdgeSelect={handleEdgeSelectFromGraph}
                  onClearNodeSelection={handleClearNodeSelection}
                  onClearEdgeSelection={handleClearEdgeSelection}
                  onNodeExpand={openExpandFilterDialog}
                  onNodeCollapse={handleNodeCollapse}
                  expandedNodes={expandedNodes}
                  queriedNodeIds={queriedNodeIds}
                  onExportReady={handleExportReady}
                  speciesFilter={speciesFilter}
                  nodeTypesFilter={nodeTypesFilter}
                  minScoreFilter={minScoreFilter}
                  maxScoreFilter={maxScoreFilter}
                  expandedNodeFilters={expandedNodeFilters}
                />
              ) : (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center p-8">
                    <div className="text-7xl mb-4 opacity-40">🔍</div>
                    <h3 className="text-xl font-semibold text-slate-700 mb-2">
                      No nodes found
                    </h3>
                    <p className="text-slate-500 max-w-md">
                      Try adjusting your search query or filters to find network
                      data.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {!isFullscreen && (
          <div className="lg:top-4 lg:h-[85vh] bg-white rounded-2xl shadow-lg border border-slate-200/60 backdrop-blur-sm flex flex-col">
            <h2 className="text-2xl font-bold text-slate-800 p-6 pb-4 border-b border-slate-100">
              Data Tables
            </h2>
            <div className="overflow-y-auto flex-1 p-6 pt-4">
              {hasData ? (
                <DataTables
                  data={data}
                  selectedNode={selectedNode}
                  selectedEdge={selectedEdge}
                  onNodeSelect={handleNodeSelectFromTable}
                  onEdgeSelect={handleEdgeSelectFromTable}
                />
              ) : (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center p-8">
                    <div className="text-7xl mb-4 opacity-40">📊</div>
                    <h3 className="text-xl font-semibold text-slate-700 mb-2">
                      No data to display
                    </h3>
                    <p className="text-slate-500 max-w-md">
                      Try adjusting your search query or filters to view network
                      data.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {expandFilterTarget && (
        <ExpandNodeFilterModal
          nodeLabel={
            expandFilterTarget.name ||
            expandFilterTarget.symbol ||
            expandFilterTarget.id
          }
          centralFilters={centralFilters}
          availableSpecies={availableSpecies}
          availableNodeTypes={availableNodeTypes}
          onCancel={() => setExpandFilterTarget(null)}
          onConfirm={handleExpandFilterConfirm}
        />
      )}
    </div>
  );
}
