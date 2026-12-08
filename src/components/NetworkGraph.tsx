"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import * as d3 from "d3";
import type { D3NodeType, D3LinkType, DocScore } from "@/types";
import {
  getNodeColor,
  getEdgeColor,
  getNodeTailwindColor,
} from "@/lib/nodeStyles";
import Legend from "./Legend";
import { getNodeConnectionCount } from "@/app/actions/getNodeConnectionCount";
import { getNodeTotalConnectionCount } from "@/app/actions/getNodeTotalConnectionCount";
import { getNodeFilteredConnectionCount } from "@/app/actions/getNodeFilteredConnectionCount";
import type { ExpandFilters } from "./ExpandNodeFilterModal";

type NodeType = D3NodeType;
type LinkType = D3LinkType;

type GraphData = {
  nodes: NodeType[];
  links: LinkType[];
};

const NODE_RADIUS = 40;
// Above this many nodes, animating the force layout settling into place
// reads as distracting jitter rather than a helpful transition, so we
// warm-start the simulation and render the settled layout immediately.
const ENTRY_ANIMATION_NODE_THRESHOLD = 8;
// Longest label that reliably fits inside a node's circle at the current
// font size; longer labels are ellipsized so text stays within the node.
const MAX_LABEL_CHARS = 10;

function truncateLabel(text: string): string {
  return text.length > MAX_LABEL_CHARS
    ? `${text.slice(0, MAX_LABEL_CHARS - 1)}…`
    : text;
}

// Longest edge label before it gets ellipsized. Collapsed relations can join
// several relation type names together (e.g. "Bind / Association"), which
// would otherwise run well past the edge itself.
const MAX_LINK_LABEL_CHARS = 24;

function truncateLinkLabel(text: string): string {
  return text.length > MAX_LINK_LABEL_CHARS
    ? `${text.slice(0, MAX_LINK_LABEL_CHARS - 1)}…`
    : text;
}

// Separator used both to join merged relation type names into a single
// display string, and to split them back apart for the edge info panel.
// No relation type name contains this sequence, so it round-trips safely.
const MERGED_TYPE_SEPARATOR = " / ";

// Prefix for the synthetic id given to a collapsed (merged) link, so it's
// distinguishable from a real, single-relation edge id.
const COLLAPSED_LINK_ID_PREFIX = "collapsed:";

// Color and geometry used to render manually highlighted nodes/links
// (click their ★ button, or right-click, to toggle), distinct from the blue
// selection ring so the two don't get confused - selection is transient
// (one node + one edge at a time), highlighting is a persistent, multi-item
// mark-up the user builds up over time. Highlighting is drawn as a dashed
// amber halo behind the node/link rather than a thicker/recolored stroke,
// so the node's type color and the link's relation color both stay legible.
const HIGHLIGHT_COLOR = "#D97706"; // amber-600
const DEFAULT_NODE_STROKE_WIDTH = 4;
const DEFAULT_LINK_STROKE_WIDTH = 2;
const HIGHLIGHT_NODE_RING_RADIUS = 47; // node r=40 + gap
const HIGHLIGHT_NODE_RING_WIDTH = 5;
const HIGHLIGHT_LINK_OUTLINE_WIDTH = 6;
// Same dash pattern as the node ring, so the two read as the same "you
// highlighted this" language.
const HIGHLIGHT_DASH_ARRAY = "5 4";
// Radius of the small ★ button used to toggle highlighting on hover. Kept
// fairly large - it's a small floating target, so it needs the extra size
// to be comfortably clickable.
const HIGHLIGHT_BTN_RADIUS = 11;

interface Props {
  data: GraphData;
  selectedNode: NodeType | null;
  selectedEdge: LinkType | null;
  onNodeSelect: (node: NodeType) => void;
  onEdgeSelect: (edge: LinkType) => void;
  onClearNodeSelection: () => void;
  onClearEdgeSelection: () => void;
  onNodeExpand?: (node: NodeType) => void;
  onNodeCollapse?: (node: NodeType) => void;
  expandedNodes?: Set<string>;
  queriedNodeIds?: string[];
  onExportReady?: (exportFn: () => void) => void;
  speciesFilter?: string[];
  nodeTypesFilter?: string[];
  minScoreFilter?: number;
  maxScoreFilter?: number;
  // Filters each expanded node was actually expanded with, keyed by node
  // id. Used instead of the central filters above for those nodes, since
  // an expansion can be fetched with its own species/node-type/score
  // filters via the Expand Node dialog.
  expandedNodeFilters?: Record<string, ExpandFilters>;
}

export default function NetworkGraph({
  data,
  selectedNode,
  selectedEdge,
  onNodeSelect: handleNodeSelect,
  onEdgeSelect: handleEdgeSelect,
  onClearNodeSelection: clearNodeSelection,
  onClearEdgeSelection: clearEdgeSelection,
  onNodeExpand,
  onNodeCollapse,
  expandedNodes,
  queriedNodeIds,
  onExportReady,
  speciesFilter,
  nodeTypesFilter,
  minScoreFilter,
  maxScoreFilter,
  expandedNodeFilters,
}: Props) {

  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomTransformRef = useRef<d3.ZoomTransform | null>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const graphDimsRef = useRef({ width: 800, height: 600 });

  const [docsToShow, setDocsToShow] = useState(20);

  // When true, all relations between the same pair of entities are merged
  // into a single displayed edge (types joined, docs combined) instead of
  // being drawn as separate curved edges.
  const [collapseRelations, setCollapseRelations] = useState(false);

  // Ids of nodes/links the user has manually highlighted (right-click to
  // toggle), rendered bold and in a distinct color. This is independent of
  // selection - unlike selectedNode/selectedEdge, any number of items can
  // be highlighted at once and they stay highlighted while browsing.
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<Set<string>>(
    new Set(),
  );
  const [highlightedLinkIds, setHighlightedLinkIds] = useState<Set<string>>(
    new Set(),
  );
  const highlightedNodeIdsRef = useRef<Set<string>>(highlightedNodeIds);
  const highlightedLinkIdsRef = useRef<Set<string>>(highlightedLinkIds);
  useEffect(() => {
    highlightedNodeIdsRef.current = highlightedNodeIds;
  }, [highlightedNodeIds]);
  useEffect(() => {
    highlightedLinkIdsRef.current = highlightedLinkIds;
  }, [highlightedLinkIds]);
  // Pending "hide the ★ button" timers, keyed by "node:<id>"/"link:<id>".
  // The button sits just outside the node/link's own hover area, so moving
  // the mouse toward it briefly leaves that area - without this buffer the
  // button would vanish mid-move, making it very hard to actually click.
  const highlightBtnHideTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const [isTipVisible, setIsTipVisible] = useState(true);
  const [isConnectionsPanelVisible, setIsConnectionsPanelVisible] =
    useState(true);

  const [showAllAliases, setShowAllAliases] = useState(false);

  const [connectionCounts, setConnectionCounts] = useState<Record<
    string,
    number
  > | null>(null);
  const [connectionCountLoading, setConnectionCountLoading] = useState(false);

  // Total connections available (in the DB) for the queried node(s) and any
  // expanded node(s), tracked across the whole session so the bottom-right
  // panel keeps a running summary rather than just the current selection.
  const [nodeTotalConnections, setNodeTotalConnections] = useState<
    Record<string, number>
  >({});
  const fetchedTotalConnectionIdsRef = useRef<Set<string>>(new Set());

  // Connections available for the queried/expanded node(s) that match the
  // currently active species/node-type/score filters from the Filters
  // panel, keyed by node id. Re-fetched whenever the filters change.
  const [nodeFilteredConnections, setNodeFilteredConnections] = useState<
    Record<string, number>
  >({});
  const fetchedFilteredConnectionKeysRef = useRef<Set<string>>(new Set());

  const selectedNodeRef = useRef<NodeType | null>(null);
  const selectedEdgeRef = useRef<LinkType | null>(null);
  const expandedNodesRef = useRef<Set<string> | undefined>(expandedNodes);
  const lastFingerprintRef = useRef<string | null>(null);

  // Groups links that connect the same unordered pair of nodes into a
  // single synthetic edge, combining their relation types and supporting
  // documents. Pairs with only one relation pass through unchanged.
  const displayLinks = useMemo(() => {
    if (!collapseRelations) return data.links;

    const groups = new Map<string, LinkType[]>();
    data.links.forEach((link) => {
      const sourceId =
        typeof link.source === "string" ? link.source : link.source.id;
      const targetId =
        typeof link.target === "string" ? link.target : link.target.id;
      const key =
        sourceId < targetId
          ? `${sourceId}::${targetId}`
          : `${targetId}::${sourceId}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(link);
    });

    return Array.from(groups.values()).map((group) => {
      if (group.length === 1) return group[0];

      const uniqueTypes = Array.from(
        new Set(group.map((link) => link.type).filter(Boolean)),
      ) as string[];

      // De-dupe supporting docs by doc_id (the same paper can back more
      // than one of the merged relations), keeping the highest score seen.
      const docsById = new Map<string, DocScore>();
      group.forEach((link) => {
        (link.docs || []).forEach((doc) => {
          const existing = docsById.get(doc.doc_id);
          if (!existing || doc.score > existing.score) {
            docsById.set(doc.doc_id, doc);
          }
        });
      });

      return {
        ...group[0],
        id: `${COLLAPSED_LINK_ID_PREFIX}${group
          .map((link) => link.id)
          .sort()
          .join(",")}`,
        type: uniqueTypes.join(MERGED_TYPE_SEPARATOR),
        docs: Array.from(docsById.values()),
      };
    });
  }, [data.links, collapseRelations]);

  // Number of connections currently loaded into the graph for each node,
  // i.e. how many of a node's total/filtered connections have actually been
  // fetched and rendered so far (independent of the collapse-relations
  // toggle, which only affects how multi-edges are drawn, not how many
  // underlying relations exist).
  const nodeDisplayedConnections = useMemo(() => {
    const counts: Record<string, number> = {};
    data.links.forEach((link) => {
      const sourceId =
        typeof link.source === "string" ? link.source : link.source.id;
      const targetId =
        typeof link.target === "string" ? link.target : link.target.id;
      counts[sourceId] = (counts[sourceId] || 0) + 1;
      counts[targetId] = (counts[targetId] || 0) + 1;
    });
    return counts;
  }, [data.links]);

  const dataFingerprint = useMemo(() => {
    const nodeKey = data.nodes
      .map((node) => `${node.id}:${node.type || ""}`)
      .sort()
      .join("|");
    const linkKey = displayLinks
      .map((link) => {
        const sourceId =
          typeof link.source === "string" ? link.source : link.source.id;
        const targetId =
          typeof link.target === "string" ? link.target : link.target.id;
        const orderedPair =
          sourceId <= targetId
            ? `${sourceId}->${targetId}`
            : `${targetId}->${sourceId}`;
        return `${orderedPair}:${link.type || ""}:${link.id || ""}`;
      })
      .sort()
      .join("|");
    return `${nodeKey}__${linkKey}`;
  }, [data.nodes, displayLinks]);

  useEffect(() => {
    selectedNodeRef.current = selectedNode ?? null;
  }, [selectedNode]);

  useEffect(() => {
    if (!selectedNode) {
      setConnectionCounts(null);
      return;
    }

    let cancelled = false;
    setConnectionCounts(null);
    setConnectionCountLoading(true);

    getNodeConnectionCount(selectedNode.id)
      .then((counts) => {
        if (!cancelled) setConnectionCounts(counts);
      })
      .catch((error) => {
        console.error("Failed to load node connection counts:", error);
        if (!cancelled) setConnectionCounts(null);
      })
      .finally(() => {
        if (!cancelled) setConnectionCountLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedNode]);

  useEffect(() => {
    const trackedIds = new Set<string>([
      ...(queriedNodeIds ?? []),
      ...(expandedNodes ?? []),
    ]);

    const idsToFetch = Array.from(trackedIds).filter(
      (id) => !fetchedTotalConnectionIdsRef.current.has(id),
    );
    if (idsToFetch.length === 0) return;

    idsToFetch.forEach((id) => fetchedTotalConnectionIdsRef.current.add(id));

    idsToFetch.forEach((id) => {
      getNodeTotalConnectionCount(id)
        .then((total) => {
          setNodeTotalConnections((prev) => ({ ...prev, [id]: total }));
        })
        .catch((error) => {
          console.error(
            `Failed to load total connection count for ${id}:`,
            error,
          );
          fetchedTotalConnectionIdsRef.current.delete(id);
        });
    });
  }, [queriedNodeIds, expandedNodes]);

  useEffect(() => {
    const trackedIds = new Set<string>([
      ...(queriedNodeIds ?? []),
      ...(expandedNodes ?? []),
    ]);

    // Expanded nodes use the filters they were actually expanded with (via
    // the Expand Node dialog); everything else falls back to the central
    // query's filters from the Filters panel.
    const filtersForId = (id: string) => {
      const expandFilters = expandedNodeFilters?.[id];
      return {
        species: expandFilters ? expandFilters.species : speciesFilter,
        nodeTypes: expandFilters ? expandFilters.nodeTypes : nodeTypesFilter,
        minScore: expandFilters ? expandFilters.minScore : minScoreFilter,
        maxScore: expandFilters ? expandFilters.maxScore : maxScoreFilter,
      };
    };

    const keyFor = (id: string) => {
      const f = filtersForId(id);
      return `${id}::${JSON.stringify([
        f.species ?? [],
        f.nodeTypes ?? [],
        f.minScore ?? null,
        f.maxScore ?? null,
      ])}`;
    };

    const idsToFetch = Array.from(trackedIds).filter(
      (id) => !fetchedFilteredConnectionKeysRef.current.has(keyFor(id)),
    );
    if (idsToFetch.length === 0) return;

    idsToFetch.forEach((id) =>
      fetchedFilteredConnectionKeysRef.current.add(keyFor(id)),
    );

    idsToFetch.forEach((id) => {
      const { species, nodeTypes, minScore, maxScore } =
        filtersForId(id);
      getNodeFilteredConnectionCount(
        id,
        species,
        nodeTypes,
        minScore,
        maxScore,
      )
        .then((total) => {
          setNodeFilteredConnections((prev) => ({ ...prev, [id]: total }));
        })
        .catch((error) => {
          console.error(
            `Failed to load filtered connection count for ${id}:`,
            error,
          );
          fetchedFilteredConnectionKeysRef.current.delete(keyFor(id));
        });
    });
  }, [
    queriedNodeIds,
    expandedNodes,
    speciesFilter,
    nodeTypesFilter,
    minScoreFilter,
    maxScoreFilter,
    expandedNodeFilters,
  ]);

  useEffect(() => {
    selectedEdgeRef.current = selectedEdge ?? null;
  }, [selectedEdge]);

  useEffect(() => {
    expandedNodesRef.current = expandedNodes;
  }, [expandedNodes]);

  const clearAllSelections = useCallback(() => {
    clearNodeSelection();
    clearEdgeSelection();
  }, [clearNodeSelection, clearEdgeSelection]);

  const handleZoomIn = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    const { width, height } = graphDimsRef.current;
    zoomRef.current.scaleBy(d3.select(svgRef.current), 1.3, [
      width / 2,
      height / 2,
    ]);
  }, []);

  const handleZoomOut = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    const { width, height } = graphDimsRef.current;
    zoomRef.current.scaleBy(d3.select(svgRef.current), 1 / 1.3, [
      width / 2,
      height / 2,
    ]);
  }, []);

  const handleResetZoom = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(500)
      .call(zoomRef.current.transform, d3.zoomIdentity);
  }, []);

  const toggleCollapseRelations = useCallback(() => {
    // Merging/splitting edges changes their ids, so a previously selected
    // edge would no longer match anything - clear it rather than leave a
    // stale, unhighlighted selection in the info panel.
    clearEdgeSelection();
    // Same problem for manually highlighted links: a merged edge gets a new
    // synthetic id, so a highlight keyed on the old id would silently stop
    // applying to anything. Node highlights are unaffected since node ids
    // don't change.
    setHighlightedLinkIds(new Set());
    setCollapseRelations((prev) => !prev);
  }, [clearEdgeSelection]);

  const toggleNodeHighlight = useCallback((id: string) => {
    setHighlightedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleLinkHighlight = useCallback((id: string) => {
    setHighlightedLinkIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const clearHighlights = useCallback(() => {
    setHighlightedNodeIds(new Set());
    setHighlightedLinkIds(new Set());
  }, []);

  useEffect(() => {
    setDocsToShow(20);
  }, [selectedEdge?.id]);

  useEffect(() => {
    setShowAllAliases(false);
  }, [selectedNode?.id]);

  const exportGraphAsImage = useCallback(() => {
    if (!svgRef.current) return;

    const svg = svgRef.current;

    // Calculate bounding box of all nodes in their original positions (not affected by zoom)
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    const nodeRadius = 40;
    const padding = 100;

    data.nodes.forEach((node) => {
      if (node.x !== undefined && node.y !== undefined) {
        minX = Math.min(minX, node.x - nodeRadius);
        minY = Math.min(minY, node.y - nodeRadius);
        maxX = Math.max(maxX, node.x + nodeRadius);
        maxY = Math.max(maxY, node.y + nodeRadius);
      }
    });

    minX -= padding;
    minY -= padding;
    maxX += padding;
    maxY += padding;

    const graphWidth = maxX - minX;
    const graphHeight = maxY - minY;

    const svgClone = svg.cloneNode(true) as SVGSVGElement;

    const mainGroup = svgClone.querySelector("g");
    if (mainGroup) {
      mainGroup.removeAttribute("transform");
    }

    const zoomControls = svgClone.querySelector("g.zoom-controls");
    if (zoomControls) {
      zoomControls.remove();
    }

    svgClone.setAttribute("width", graphWidth.toString());
    svgClone.setAttribute("height", graphHeight.toString());
    svgClone.setAttribute(
      "viewBox",
      `${minX} ${minY} ${graphWidth} ${graphHeight}`,
    );

    const svgData = new XMLSerializer().serializeToString(svgClone);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();

    const scaleFactor = 4;
    canvas.width = graphWidth * scaleFactor;
    canvas.height = graphHeight * scaleFactor;

    img.onload = () => {
      if (!ctx) return;

      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.scale(scaleFactor, scaleFactor);
      ctx.drawImage(img, 0, 0, graphWidth, graphHeight);

      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `network-graph-${new Date().getTime()}.png`;
          link.click();
          URL.revokeObjectURL(url);
        },
        "image/png",
        1.0,
      );
    };

    const svgBlob = new Blob([svgData], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(svgBlob);
    img.src = url;
  }, [data.nodes]);

  useEffect(() => {
    if (onExportReady) {
      onExportReady(exportGraphAsImage);
    }
  }, [onExportReady, exportGraphAsImage]);

  useEffect(() => {
    if (!svgRef.current) return;
    if (lastFingerprintRef.current === dataFingerprint) {
      return;
    }
    lastFingerprintRef.current = dataFingerprint;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const isNodeExpanded = (nodeId: string) =>
      expandedNodesRef.current?.has(nodeId) ?? false;

    // Hide a highlight ★ button after a short delay rather than instantly,
    // so briefly passing through the gap between the node/link and its
    // (slightly offset) button doesn't make the button disappear before the
    // user can actually reach and click it. Re-entering the node/link or
    // the button itself cancels the pending hide. The button is purely
    // hover-driven - it hides on leaving even if the item stays highlighted,
    // so the highlight itself (the dashed ring/outline) is the only
    // persistent marker.
    const scheduleHighlightBtnHide = (key: string, btnEl: SVGGElement) => {
      const timers = highlightBtnHideTimersRef.current;
      const existing = timers.get(key);
      if (existing) clearTimeout(existing);
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          d3.select(btnEl).style("opacity", 0);
        }, 300),
      );
    };
    const cancelHighlightBtnHide = (key: string) => {
      const timers = highlightBtnHideTimersRef.current;
      const existing = timers.get(key);
      if (existing) {
        clearTimeout(existing);
        timers.delete(key);
      }
    };

    const container = svg.node()?.parentElement;
    const width = container ? container.clientWidth : 800;
    const height = container ? container.clientHeight : 600;

    svg.attr("width", width).attr("height", height);
    graphDimsRef.current = { width, height };

    const g = svg.append("g");

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 10])
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
        zoomTransformRef.current = event.transform;
      });

    svg.call(zoom);
    // Disable d3's built-in double-click-to-zoom: it conflicts with double-clicking
    // nodes to expand them.
    svg.on("dblclick.zoom", null);
    zoomRef.current = zoom;

    if (zoomTransformRef.current) {
      svg.call(zoom.transform, zoomTransformRef.current);
    }

    const linkMap = new Map<string, LinkType[]>();
    displayLinks.forEach((link) => {
      const sourceId =
        typeof link.source === "string" ? link.source : link.source.id;
      const targetId =
        typeof link.target === "string" ? link.target : link.target.id;
      const key =
        sourceId < targetId
          ? `${sourceId}-${targetId}`
          : `${targetId}-${sourceId}`;

      if (!linkMap.has(key)) {
        linkMap.set(key, []);
      }
      linkMap.get(key)!.push(link);
    });

    const linksWithCurve: (LinkType & { curveOffset: number })[] =
      displayLinks.map((link) => {
        const sourceId =
          typeof link.source === "string" ? link.source : link.source.id;
        const targetId =
          typeof link.target === "string" ? link.target : link.target.id;
        const key =
          sourceId < targetId
            ? `${sourceId}-${targetId}`
            : `${targetId}-${sourceId}`;
        const siblings = linkMap.get(key)!;

        let curveOffset = 0;
        if (siblings.length > 1) {
          const index = siblings.indexOf(link);
          const baseSpacing = 80;
          const exponentialFactor = Math.pow(siblings.length, 0.6);
          const totalSpread = baseSpacing * exponentialFactor;

          if (siblings.length === 2) {
            curveOffset = index === 0 ? -totalSpread / 2 : totalSpread / 2;
          } else if (siblings.length === 3) {
            curveOffset =
              index === 0
                ? -totalSpread / 2
                : index === 1
                  ? 0
                  : totalSpread / 2;
          } else {
            const step = totalSpread / (siblings.length - 1);
            curveOffset = -totalSpread / 2 + index * step;
          }
        }

        return { ...link, curveOffset };
      });

    const simulation = d3
      .forceSimulation<NodeType>(data.nodes)
      .force(
        "link",
        d3
          .forceLink<NodeType, LinkType & { curveOffset: number }>(
            linksWithCurve,
          )
          .id((d) => d.id)
          .distance(200),
      )
      .force("charge", d3.forceManyBody().strength(-1500))
      // Hard floor on top of the charge force: guarantees nodes never
      // visually overlap regardless of how many nodes share a neighborhood
      // (e.g. two expanded central nodes whose surrounding nodes meet).
      .force("collide", d3.forceCollide<NodeType>(NODE_RADIUS + 8).strength(1))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("x", d3.forceX(width / 2).strength(0.05))
      .force("y", d3.forceY(height / 2).strength(0.05));

    // Above the threshold, pre-settle the layout synchronously (no visible
    // ticks yet) so the graph appears in its final position instead of
    // animating/bouncing into place.
    const skipEntryAnimation =
      data.nodes.length > ENTRY_ANIMATION_NODE_THRESHOLD;
    if (skipEntryAnimation) {
      simulation.stop();
      const iterations = Math.ceil(
        Math.log(simulation.alphaMin()) / Math.log(1 - simulation.alphaDecay()),
      );
      for (let i = 0; i < iterations; i++) {
        simulation.tick();
      }
    }

    // Create a group for the highlighted-link outline, under everything
    // else so it reads as a halo behind the link rather than covering it.
    const linkHighlightOutlineGroup = g.append("g");
    // Create a group for links first so they appear behind nodes
    const linkGroup = g.append("g");
    const edgeSelectionRingGroup = g.append("g");
    // Create a group for the highlighted-node ring, under the selection
    // ring/node so it reads as a halo rather than a thicker node border.
    const nodeHighlightRingGroup = g.append("g");
    const selectionRingGroup = g.append("g");
    const nodeGroup = g.append("g");
    const labelGroup = g.append("g");
    // Create a group for the highlight star buttons (nodes and links). Kept
    // topmost so the button is always clickable, even over labels/edges.
    const highlightBtnGroup = g.append("g");

    // Dashed outline drawn behind highlighted links, echoing the node's
    // dashed halo. Kept behind (and wider than) the link itself so the
    // link's own type color and width stay intact rather than being
    // painted over.
    const linkHighlightOutline = linkHighlightOutlineGroup
      .selectAll("path")
      .data(linksWithCurve)
      .join("path")
      .attr("stroke", HIGHLIGHT_COLOR)
      .attr("stroke-width", HIGHLIGHT_LINK_OUTLINE_WIDTH)
      .attr("stroke-dasharray", HIGHLIGHT_DASH_ARRAY)
      .attr("fill", "none")
      .attr("opacity", (d) =>
        highlightedLinkIdsRef.current.has(d.id) ? 0.9 : 0,
      )
      .attr("class", "link-highlight-outline")
      .style("pointer-events", "none");

    const link = linkGroup
      .selectAll("path")
      .data(linksWithCurve)
      .join("path")
      .attr("stroke", (d) => getEdgeColor(d.type))
      .attr("stroke-width", DEFAULT_LINK_STROKE_WIDTH)
      .attr("fill", "none")
      .attr("class", "link");

    const edgeSelectionRing = edgeSelectionRingGroup
      .selectAll("path")
      .data(linksWithCurve)
      .join("path")
      .attr("stroke", "#60A5FA")
      .attr("stroke-width", 18)
      .attr("fill", "none")
      .attr("opacity", 0)
      .attr("class", "edge-selection-ring")
      .style("pointer-events", "none");

    const linkHitArea = linkGroup
      .selectAll("path.link-hit-area")
      .data(linksWithCurve)
      .join("path")
      .attr("stroke", "transparent")
      .attr("stroke-width", 18)
      .attr("fill", "none")
      .attr("class", "link-hit-area")
      .style("cursor", "pointer")
      .on("click", (event, d) => {
        event.stopPropagation();
        handleEdgeSelect(d);
        clearNodeSelection();

        selectionRing.attr("opacity", 0);
        edgeSelectionRing.attr("opacity", 0);

        edgeSelectionRing.each(function (ringData) {
          if (ringData === d) {
            d3.select(this).attr("opacity", 0.4);
          }
        });
      })
      .on("mouseenter", function (event, d) {
        edgeSelectionRing.each(function (ringData) {
          if (ringData === d) {
            const currentSelectedEdge = selectedEdgeRef.current;
            const isSelected =
              currentSelectedEdge && currentSelectedEdge.id === d.id;
            if (!isSelected) {
              d3.select(this)
                .attr("stroke", "#9CA3AF")
                .attr("opacity", 0.3);
            }
          }
        });
      })
      .on("mouseleave", function (event, d) {
        edgeSelectionRing.each(function (ringData) {
          if (ringData === d) {
            const currentSelectedEdge = selectedEdgeRef.current;
            const isSelected =
              currentSelectedEdge && currentSelectedEdge.id === d.id;
            if (!isSelected) {
              d3.select(this).attr("opacity", 0);
            }
          }
        });
      })
      .on("contextmenu", (event, d) => {
        // Right-click is a power-user shortcut for the same toggle the ★
        // hover button does - independent of (and not disturbing) selection.
        event.preventDefault();
        event.stopPropagation();
        toggleLinkHighlight(d.id);
      });

    // Full (untruncated) relation type text on hover, most useful when
    // relations are collapsed and the on-canvas label is ellipsized.
    linkHitArea.append("title").text((d) => d.type || "");

    const linkLabels = linkGroup
      .selectAll("text")
      .data(linksWithCurve)
      .join("text")
      .attr("class", "link-label")
      .text((d) => truncateLinkLabel(d.type || ""))
      .attr("text-anchor", "middle")
      .attr("dy", -5)
      .attr("font-size", "9px")
      .attr("fill", (d) =>
        highlightedLinkIdsRef.current.has(d.id) ? HIGHLIGHT_COLOR : "#777",
      )
      .style("pointer-events", "none")
      .style("opacity", (d) =>
        highlightedLinkIdsRef.current.has(d.id) ? 0.95 : 0.6,
      )
      .style("font-weight", (d) =>
        highlightedLinkIdsRef.current.has(d.id) ? "800" : "500",
      );

    // Star button that toggles a link's highlight - only ever visible on
    // hover (of the link or the button itself), whether or not the link is
    // currently highlighted, so it doesn't clutter the graph otherwise.
    const linkHighlightBtn = highlightBtnGroup
      .selectAll("g.link-highlight-btn")
      .data(linksWithCurve)
      .join("g")
      .attr("class", "link-highlight-btn")
      .style("cursor", "pointer")
      .style("opacity", 0)
      .on("click", (event, d) => {
        event.stopPropagation();
        toggleLinkHighlight(d.id);
      })
      .on("mouseenter", function (event, d) {
        cancelHighlightBtnHide(`link:${d.id}`);
        d3.select(this).style("opacity", 1);
      })
      .on("mouseleave", function (event, d) {
        scheduleHighlightBtnHide(`link:${d.id}`, this as SVGGElement);
      });
    linkHighlightBtn
      .append("circle")
      .attr("r", HIGHLIGHT_BTN_RADIUS)
      .attr("fill", "white")
      .attr("stroke", HIGHLIGHT_COLOR)
      .attr("stroke-width", 1.5);
    linkHighlightBtn
      .append("text")
      .text("★")
      .attr("text-anchor", "middle")
      .attr("dy", 4)
      .attr("font-size", "11px")
      .attr("fill", HIGHLIGHT_COLOR)
      .style("pointer-events", "none")
      .style("user-select", "none");
    linkHighlightBtn
      .append("title")
      .text((d) =>
        highlightedLinkIdsRef.current.has(d.id)
          ? "Remove highlight"
          : "Highlight this link",
      );

    linkHitArea
      .on("mouseenter.highlightBtn", (event, d) => {
        cancelHighlightBtnHide(`link:${d.id}`);
        linkHighlightBtn.each(function (btnData) {
          if (btnData === d) {
            d3.select(this).style("opacity", 1);
          }
        });
      })
      .on("mouseleave.highlightBtn", (event, d) => {
        linkHighlightBtn.each(function (btnData) {
          if (btnData === d) {
            scheduleHighlightBtnHide(`link:${d.id}`, this as SVGGElement);
          }
        });
      });

    // Halo drawn behind highlighted nodes - dashed so it reads distinctly
    // from the solid blue selection ring even when both are visible.
    const nodeHighlightRing = nodeHighlightRingGroup
      .selectAll("circle")
      .data(data.nodes)
      .join("circle")
      .attr("r", HIGHLIGHT_NODE_RING_RADIUS)
      .attr("fill", "none")
      .attr("stroke", HIGHLIGHT_COLOR)
      .attr("stroke-width", HIGHLIGHT_NODE_RING_WIDTH)
      .attr("stroke-dasharray", HIGHLIGHT_DASH_ARRAY)
      .attr("opacity", (d) =>
        highlightedNodeIdsRef.current.has(d.id) ? 0.8 : 0,
      )
      .attr("class", "node-highlight-ring")
      .style("pointer-events", "none");

    const selectionRing = selectionRingGroup
      .selectAll("circle")
      .data(data.nodes)
      .join("circle")
      .attr("r", 40)
      .attr("fill", "none")
      .attr("stroke", "#60A5FA")
      .attr("stroke-width", 20)
      .attr("opacity", 0)
      .attr("class", "selection-ring")
      .style("pointer-events", "none");

    const node = nodeGroup
      .selectAll("circle")
      .data(data.nodes)
      .join("circle")
      .attr("r", 40)
      .attr("fill", (d) => getNodeColor(d.type).fill)
      .attr("stroke", (d) => {
        if (isNodeExpanded(d.id)) {
          return "#9333EA";
        }
        return getNodeColor(d.type).stroke;
      })
      .attr("stroke-width", DEFAULT_NODE_STROKE_WIDTH)
      .attr("class", "node")
      .style("cursor", "pointer")
      .on("click", (event, d) => {
        event.stopPropagation();
        handleNodeSelect(d);
        clearEdgeSelection();

        selectionRing.attr("opacity", 0);

        selectionRing.each(function (ringData) {
          if (ringData.id === d.id) {
            d3.select(this).attr("opacity", 0.4);
          }
        });
      })
      .on("dblclick", (event, d) => {
        event.stopPropagation();
        if (onNodeExpand) {
          onNodeExpand(d);
        }
      })
      .on("mouseenter", function (event, d) {
        selectionRing.each(function (ringData) {
          if (ringData.id === d.id) {
            const currentSelectedNode = selectedNodeRef.current;
            const isSelected =
              currentSelectedNode && currentSelectedNode.id === d.id;
            if (!isSelected) {
              d3.select(this)
                .attr("stroke", "#9CA3AF")
                .attr("opacity", 0.4);
            }
          }
        });
        cancelHighlightBtnHide(`node:${d.id}`);
        nodeHighlightBtn.each(function (btnData) {
          if (btnData.id === d.id) {
            d3.select(this).style("opacity", 1);
          }
        });
      })
      .on("mouseleave", function (event, d) {
        selectionRing.each(function (ringData) {
          if (ringData.id === d.id) {
            const currentSelectedNode = selectedNodeRef.current;
            const isSelected =
              currentSelectedNode && currentSelectedNode.id === d.id;
            if (!isSelected) {
              d3.select(this).attr("opacity", 0);
            }
          }
        });
        // Hide the star button after a short delay, unless the mouse
        // actually landed on the button, which cancels this.
        nodeHighlightBtn.each(function (btnData) {
          if (btnData.id === d.id) {
            scheduleHighlightBtnHide(`node:${d.id}`, this as SVGGElement);
          }
        });
      })
      .on("contextmenu", (event, d) => {
        // Right-click is a power-user shortcut for the same toggle the ★
        // hover button does - independent of (and not disturbing) selection.
        event.preventDefault();
        event.stopPropagation();
        toggleNodeHighlight(d.id);
      })
      // @ts-expect-error - D3 type compatibility issue with drag behavior
      .call(drag(simulation));

    node.append("title").text((d) => {
      const isExpanded = isNodeExpanded(d.id);
      return `${d.name || d.id}\n${
        isExpanded
          ? "(Expanded - already showing adjacent nodes)"
          : "(Double-click to expand and show adjacent nodes)"
      }`;
    });

    const nodeLabels = labelGroup
      .selectAll("text")
      .data(data.nodes)
      .join("text")
      .attr("class", "node-label")
      .attr("text-anchor", "middle")
      .attr("dy", 5)
      .attr("font-size", "12px")
      .text((d) => truncateLabel(d.symbol || d.name || d.id))
      .attr("pointer-events", "none")
      .style("user-select", "none")
      .style("font-weight", (d) =>
        highlightedNodeIdsRef.current.has(d.id) ? "800" : "400",
      );

    // Star button that toggles a node's highlight - only ever visible on
    // hover (of the node or the button itself), whether or not the node is
    // currently highlighted, so it doesn't clutter the graph otherwise.
    const nodeHighlightBtn = highlightBtnGroup
      .selectAll("g.node-highlight-btn")
      .data(data.nodes)
      .join("g")
      .attr("class", "node-highlight-btn")
      .style("cursor", "pointer")
      .style("opacity", 0)
      .on("click", (event, d) => {
        event.stopPropagation();
        toggleNodeHighlight(d.id);
      })
      .on("mouseenter", function (event, d) {
        cancelHighlightBtnHide(`node:${d.id}`);
        d3.select(this).style("opacity", 1);
      })
      .on("mouseleave", function (event, d) {
        scheduleHighlightBtnHide(`node:${d.id}`, this as SVGGElement);
      });
    nodeHighlightBtn
      .append("circle")
      .attr("r", HIGHLIGHT_BTN_RADIUS)
      .attr("fill", "white")
      .attr("stroke", HIGHLIGHT_COLOR)
      .attr("stroke-width", 1.5);
    nodeHighlightBtn
      .append("text")
      .text("★")
      .attr("text-anchor", "middle")
      .attr("dy", 4)
      .attr("font-size", "11px")
      .attr("fill", HIGHLIGHT_COLOR)
      .style("pointer-events", "none")
      .style("user-select", "none");
    nodeHighlightBtn
      .append("title")
      .text((d) =>
        highlightedNodeIdsRef.current.has(d.id)
          ? "Remove highlight"
          : "Highlight this node",
      );

    svg.on("click", () => {
      clearAllSelections();

      selectionRing.attr("opacity", 0);
      edgeSelectionRing.attr("opacity", 0);
    });

    function createCurvedPath(
      source: NodeType,
      target: NodeType,
      curveOffset: number,
    ) {
      const dx = target.x! - source.x!;
      const dy = target.y! - source.y!;
      const dr = Math.sqrt(dx * dx + dy * dy);

      if (curveOffset === 0) {
        return `M${source.x},${source.y}L${target.x},${target.y}`;
      } else {
        const perpX = -dy / dr;
        const perpY = dx / dr;

        const midX = (source.x! + target.x!) / 2;
        const midY = (source.y! + target.y!) / 2;
        const controlX = midX + perpX * curveOffset;
        const controlY = midY + perpY * curveOffset;

        return `M${source.x},${source.y}Q${controlX},${controlY} ${target.x},${target.y}`;
      }
    }

    function getCurvedMidpoint(
      source: NodeType,
      target: NodeType,
      curveOffset: number,
    ) {
      if (curveOffset === 0) {
        return {
          x: (source.x! + target.x!) / 2,
          y: (source.y! + target.y!) / 2,
        };
      } else {
        const dx = target.x! - source.x!;
        const dy = target.y! - source.y!;
        const dr = Math.sqrt(dx * dx + dy * dy);

        const perpX = -dy / dr;
        const perpY = dx / dr;

        const midX = (source.x! + target.x!) / 2;
        const midY = (source.y! + target.y!) / 2;
        const controlX = midX + perpX * curveOffset;
        const controlY = midY + perpY * curveOffset;

        // Quadratic Bézier curve point at t=0.5
        // B(t) = (1-t)²P₀ + 2(1-t)tP₁ + t²P₂
        // At t=0.5: B(0.5) = 0.25P₀ + 0.5P₁ + 0.25P₂
        const t = 0.5;
        const x =
          (1 - t) * (1 - t) * source.x! +
          2 * (1 - t) * t * controlX +
          t * t * target.x!;
        const y =
          (1 - t) * (1 - t) * source.y! +
          2 * (1 - t) * t * controlY +
          t * t * target.y!;

        return { x, y };
      }
    }

    function renderTick() {
      const pathGenerator = (d: LinkType & { curveOffset: number }) =>
        createCurvedPath(
          d.source as NodeType,
          d.target as NodeType,
          d.curveOffset,
        );

      link.attr("d", pathGenerator);
      linkHitArea.attr("d", pathGenerator);
      edgeSelectionRing.attr("d", pathGenerator);
      linkHighlightOutline.attr("d", pathGenerator);

      node.attr("cx", (d) => d.x!).attr("cy", (d) => d.y!);
      selectionRing.attr("cx", (d) => d.x!).attr("cy", (d) => d.y!);
      nodeHighlightRing.attr("cx", (d) => d.x!).attr("cy", (d) => d.y!);
      // Star button sits at the node's upper right, overlapping its edge
      // (rather than floating clear of it) so the cursor never has to cross
      // empty space - and thus never has to fully leave the node's own
      // hover area - to get from the node to the button.
      nodeHighlightBtn.attr(
        "transform",
        (d) => `translate(${d.x! + 25},${d.y! - 25})`,
      );

      nodeLabels.attr("x", (d) => d.x!).attr("y", (d) => d.y!);

      // Position link labels (and their highlight star) following the
      // curve of each edge
      linkLabels.each(function (d) {
        const midpoint = getCurvedMidpoint(
          d.source as NodeType,
          d.target as NodeType,
          d.curveOffset,
        );
        d3.select(this).attr("x", midpoint.x).attr("y", midpoint.y);
      });
      linkHighlightBtn.each(function (d) {
        const midpoint = getCurvedMidpoint(
          d.source as NodeType,
          d.target as NodeType,
          d.curveOffset,
        );
        // Offset below the link (labels sit above it) so the two don't
        // overlap, but only just - close enough to stay within/near the
        // link's own (wider) invisible hit area so there's no real gap to
        // cross to reach the button.
        d3.select(this).attr(
          "transform",
          `translate(${midpoint.x},${midpoint.y + 10})`,
        );
      });
    }

    simulation.on("tick", renderTick);

    if (skipEntryAnimation) {
      // Simulation is stopped and already pre-settled above - paint the
      // final positions once instead of animating into them.
      renderTick();
    }

    function drag(simulation: d3.Simulation<NodeType, undefined>) {
      return d3
        .drag<SVGCircleElement, NodeType>()
        .on("start", (event, d) => {
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
        })
        .on("end", (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        });
    }
  }, [
    data,
    displayLinks,
    dataFingerprint,
    handleNodeSelect,
    handleEdgeSelect,
    clearNodeSelection,
    clearEdgeSelection,
    clearAllSelections,
    onNodeExpand,
    toggleNodeHighlight,
    toggleLinkHighlight,
  ]);

  // Effect to handle external selection changes (from DataTables), and to
  // (re)apply the persistent highlight styling on top - it also owns the
  // "reset to base" step, so it's the single place that needs to know about
  // highlights to avoid a selection change wiping them out.
  useEffect(() => {
    if (!svgRef.current) return;

    const svg = d3.select(svgRef.current);
    const nodes = svg.selectAll("circle.node");
    const links = svg.selectAll("path.link");
    const linkLabels = svg.selectAll("text.link-label");
    const nodeLabels = svg.selectAll("text.node-label");
    const rings = svg.selectAll("circle.selection-ring");
    const edgeRings = svg.selectAll("path.edge-selection-ring");
    const nodeHighlightRings = svg.selectAll("circle.node-highlight-ring");
    const linkHighlightOutlines = svg.selectAll("path.link-highlight-outline");

    // Reset the base (expanded/type) node stroke - highlighting no longer
    // touches this, it's conveyed entirely by the dashed halo + label
    // weight below, so a node's own color/width stays legible.
    nodes
      .attr("stroke", (d) => {
        const nodeData = d as NodeType;
        if (expandedNodes && expandedNodes.has(nodeData.id)) {
          return "#9333EA";
        }
        return getNodeColor(nodeData.type).stroke;
      })
      .attr("stroke-width", DEFAULT_NODE_STROKE_WIDTH);
    nodeLabels.style("font-weight", (d) =>
      highlightedNodeIds.has((d as NodeType).id) ? "800" : "400",
    );
    nodeHighlightRings.attr("opacity", (d) =>
      highlightedNodeIds.has((d as NodeType).id) ? 0.8 : 0,
    );
    // Note: the ★ buttons themselves are intentionally left alone here -
    // their visibility is purely hover-driven (see the D3 event handlers
    // above), not tied to highlight state.

    // Reset the base link stroke likewise - highlighting is a dashed
    // outline behind the link, not a recoloring of it.
    links
      .attr("stroke", (d) => getEdgeColor((d as LinkType).type))
      .attr("stroke-width", DEFAULT_LINK_STROKE_WIDTH);
    linkLabels
      .attr("fill", (d) =>
        highlightedLinkIds.has((d as LinkType).id) ? HIGHLIGHT_COLOR : "#777",
      )
      .style("opacity", (d) =>
        highlightedLinkIds.has((d as LinkType).id) ? 0.95 : 0.6,
      )
      .style("font-weight", (d) =>
        highlightedLinkIds.has((d as LinkType).id) ? "800" : "500",
      );
    linkHighlightOutlines.attr("opacity", (d) =>
      highlightedLinkIds.has((d as LinkType).id) ? 0.9 : 0,
    );

    rings.attr("opacity", 0);
    edgeRings.attr("opacity", 0);

    if (selectedNode) {
      nodes.each(function (d) {
        const nodeData = d as NodeType;
        if (nodeData.id === selectedNode.id) {
          rings.each(function (ringData) {
            const rd = ringData as NodeType;
            if (rd.id === selectedNode.id) {
              d3.select(this).attr("opacity", 0.4);
            }
          });
        }
      });
    }

    if (selectedEdge) {
      links.each(function (d) {
        const linkData = d as LinkType & { curveOffset: number };
        const sourceId =
          typeof linkData.source === "string"
            ? linkData.source
            : linkData.source.id;
        const targetId =
          typeof linkData.target === "string"
            ? linkData.target
            : linkData.target.id;
        const selectedSourceId =
          typeof selectedEdge.source === "string"
            ? selectedEdge.source
            : selectedEdge.source.id;
        const selectedTargetId =
          typeof selectedEdge.target === "string"
            ? selectedEdge.target
            : selectedEdge.target.id;

        if (
          ((sourceId === selectedSourceId && targetId === selectedTargetId) ||
            (sourceId === selectedTargetId && targetId === selectedSourceId)) &&
          selectedEdge.id === linkData.id
        ) {
          edgeRings.each(function (ringData) {
            const rd = ringData as LinkType & { curveOffset: number };
            if (rd === linkData) {
              d3.select(this).attr("opacity", 0.4);
            }
          });
        }
      });
    }
  }, [selectedNode, selectedEdge, expandedNodes, highlightedNodeIds, highlightedLinkIds]);

  return (
    <div className="relative w-full h-full">
      <div className="absolute inset-0 overflow-hidden rounded-xl">
        <svg ref={svgRef} className="w-full h-full"></svg>
      </div>

      <div className="absolute top-4 left-4 z-10 flex items-center gap-1 bg-white/95 backdrop-blur-sm rounded-lg shadow-sm border border-slate-200 p-1">
        <button
          onClick={toggleCollapseRelations}
          aria-pressed={collapseRelations}
          className={`flex items-center gap-1.5 px-3 h-8 rounded-md text-xs font-medium transition-colors ${
            collapseRelations
              ? "bg-purple-600 text-white hover:bg-purple-700"
              : "text-slate-700 hover:bg-slate-100"
          }`}
          title={
            collapseRelations
              ? "Expand: show each relationship between two entities as a separate edge"
              : "Collapse: merge all relationships between two entities into one edge"
          }
        >
          <svg
            className="w-3.5 h-3.5 flex-shrink-0"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            {collapseRelations ? (
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M8 7h8m-8 5h8m-8 5h8M4 7h.01M4 12h.01M4 17h.01"
              />
            ) : (
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h10M4 18h16"
              />
            )}
          </svg>
          <span>
            {collapseRelations ? "Relations Collapsed" : "Collapse Relations"}
          </span>
        </button>
        {(highlightedNodeIds.size > 0 || highlightedLinkIds.size > 0) && (
          <button
            onClick={clearHighlights}
            className="flex items-center gap-1.5 px-3 h-8 rounded-md text-xs font-medium text-white transition-colors"
            style={{ backgroundColor: HIGHLIGHT_COLOR }}
            title="Hover a highlighted item and click its ★ button to un-highlight it individually, or click here to clear all"
          >
            <svg
              className="w-3.5 h-3.5 flex-shrink-0"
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
            <span>
              Clear Highlights (
              {highlightedNodeIds.size + highlightedLinkIds.size})
            </span>
          </button>
        )}
      </div>

      <div className="absolute top-4 right-4 z-10 flex items-center gap-1 bg-white/95 backdrop-blur-sm rounded-lg shadow-sm border border-slate-200 p-1">
        <button
          onClick={handleZoomOut}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 transition-colors text-lg font-medium leading-none"
          aria-label="Zoom out"
          title="Zoom out"
        >
          −
        </button>
        <button
          onClick={handleResetZoom}
          className="px-3 h-8 flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 transition-colors text-xs font-medium"
          aria-label="Reset zoom"
          title="Reset zoom"
        >
          Reset
        </button>
        <button
          onClick={handleZoomIn}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 transition-colors text-lg font-medium leading-none"
          aria-label="Zoom in"
          title="Zoom in"
        >
          +
        </button>
      </div>

      <div className="absolute bottom-4 right-4 z-10 flex items-end gap-2">
        {(() => {
          const trackedIds = Array.from(
            new Set<string>([
              ...(queriedNodeIds ?? []),
              ...(expandedNodes ?? []),
            ]),
          );
          if (trackedIds.length === 0) return null;

          const getLabel = (id: string) => {
            const node = data.nodes.find((n) => n.id === id);
            return node?.symbol || node?.name || id;
          };

          return (
            <div className="bg-white/95 backdrop-blur-sm rounded-lg shadow-lg border border-slate-200 max-w-[320px] max-h-[40vh] overflow-y-auto text-sm">
              <button
                onClick={() =>
                  setIsConnectionsPanelVisible(!isConnectionsPanelVisible)
                }
                className="w-full flex items-center justify-between gap-2 px-3 h-8 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors rounded-lg"
                aria-label={
                  isConnectionsPanelVisible
                    ? "Collapse total relations"
                    : "Expand total relations"
                }
              >
                <span>Total Relations</span>
                <svg
                  className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${
                    isConnectionsPanelVisible ? "rotate-180" : ""
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </button>
              {isConnectionsPanelVisible && (
                <div className="px-3 pb-3">
                  <table className="w-full table-fixed text-xs border-collapse">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="text-left font-medium pb-1">Entity</th>
                        <th
                          className="text-right font-medium pb-1 w-14"
                          title="Relations currently loaded into the graph"
                        >
                          Displayed
                        </th>
                        <th
                          className="text-right font-medium pb-1 w-24"
                          title="Relations matching the active filters, of the total available"
                        >
                          Filtered/Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {trackedIds.map((id) => {
                        const isQueried = queriedNodeIds?.includes(id);
                        return (
                          <tr key={id}>
                            <td
                              className="text-slate-700 truncate py-1 pr-1"
                              title={`${getLabel(id)} (${isQueried ? "queried" : "expanded"})`}
                            >
                              {getLabel(id)}
                              <span className="text-slate-400 ml-1">
                                {isQueried ? "(q)" : "(e)"}
                              </span>
                            </td>
                            <td className="text-right font-medium text-slate-900 py-1">
                              {nodeDisplayedConnections[id] ?? 0}
                            </td>
                            <td className="text-right font-medium text-slate-900 py-1">
                              {nodeFilteredConnections[id] ?? "…"} of{" "}
                              {nodeTotalConnections[id] ?? "…"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}
        <Legend />
      </div>

      <div className="absolute bottom-4 left-4 bg-blue-50 border border-blue-200 rounded-lg shadow-sm max-w-xs">
        <button
          onClick={() => setIsTipVisible(!isTipVisible)}
          className="w-full flex items-center justify-between gap-2 px-3 h-8 text-xs font-medium text-blue-800 hover:bg-blue-100 transition-colors rounded-lg"
          aria-label={isTipVisible ? "Collapse tip" : "Expand tip"}
        >
          <div className="flex items-center gap-1.5">
            <svg
              className="w-3.5 h-3.5 flex-shrink-0"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path
                fillRule="evenodd"
                d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                clipRule="evenodd"
              />
            </svg>
            <span>Tip</span>
          </div>
          <svg
            className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${
              isTipVisible ? "rotate-180" : ""
            }`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 9l-7 7-7-7"
            />
          </svg>
        </button>
        {isTipVisible && (
          <div className="px-3 pb-2 text-xs text-blue-800 border-t border-blue-200">
            <div className="pt-2 space-y-2">
              <div>
                <strong>Double-click</strong> an entity or use the{" "}
                <strong>Expand Entity</strong> button to reveal relations.
              </div>
              <div>
                <strong>Scroll</strong> to zoom in or out.
              </div>
              <div>
                <strong>Hover</strong> an entity or relation and click its{" "}
                <strong>★</strong> button to give it a persistent highlight
                ring; hover it again and click ★ to remove it.
              </div>
            </div>
          </div>
        )}
      </div>

      {selectedNode && (
        <div className="absolute top-4 right-4 bg-white shadow-xl rounded-lg border border-gray-300 max-w-sm min-w-[280px] max-h-[calc(100vh-2rem)] overflow-hidden z-20 sm:max-w-xs sm:min-w-[250px] md:right-4 sm:right-2 animate-in slide-in-from-right-2 duration-200">
          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 px-4 py-3 border-b border-gray-200">
            <div className="flex justify-between items-start">
              <div className="flex-1 min-w-0">
                <h3
                  className="text-lg font-semibold text-gray-900"
                  title={selectedNode.symbol || selectedNode.name}
                >
                  {selectedNode.symbol || selectedNode.name}
                </h3>
              </div>
              <button
                onClick={clearNodeSelection}
                className="flex-shrink-0 ml-2 p-1 text-gray-400 hover:text-gray-600 hover:bg-white rounded-full transition-colors"
                aria-label="Close panel"
              >
                <svg
                  className="w-5 h-5"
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
            </div>
          </div>

          <div className="p-4 space-y-3 max-h-80 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-gray-100">
            <div className="flex items-center space-x-2">
              <span className="text-sm font-medium text-gray-700">Type:</span>
              {(() => {
                const colors = getNodeTailwindColor(selectedNode.type);
                return (
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${colors.bg} ${colors.text}`}
                  >
                    {selectedNode.type || "Unknown"}
                  </span>
                );
              })()}
            </div>

            {selectedNode.name && (
              <div className="flex items-start space-x-2">
                <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                  Name:
                </span>
                <span className="text-sm text-gray-900 break-words">
                  {selectedNode.name}
                </span>
              </div>
            )}

            {selectedNode.aliases && selectedNode.aliases.length > 0 && (
              <div className="flex items-start space-x-2">
                <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                  Aliases:
                </span>
                <span className="text-sm text-gray-900 break-words">
                  {(showAllAliases
                    ? selectedNode.aliases
                    : selectedNode.aliases.slice(0, 3)
                  ).join(", ")}
                  {selectedNode.aliases.length > 3 && (
                    <button
                      onClick={() => setShowAllAliases((prev) => !prev)}
                      className="ml-1 text-blue-600 hover:text-blue-800 font-medium underline decoration-2 underline-offset-2"
                    >
                      {showAllAliases
                        ? "Show less"
                        : `+${selectedNode.aliases.length - 3} more`}
                    </button>
                  )}
                </span>
              </div>
            )}

            {selectedNode.uniprot_id && (
              <div className="flex items-start space-x-2">
                <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                  UniProt ID:
                </span>
                <a
                  href={`https://www.uniprot.org/uniprotkb/${selectedNode.uniprot_id}/entry`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 text-sm underline decoration-2 underline-offset-2 break-all"
                >
                  {selectedNode.uniprot_id}
                </a>
              </div>
            )}

            {selectedNode.type?.toLowerCase() === "gene" && selectedNode.id && (
              <div className="flex items-start space-x-2">
                <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                  NCBI Gene ID:
                </span>
                <a
                  href={`https://www.ncbi.nlm.nih.gov/gene/${selectedNode.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 text-sm underline decoration-2 underline-offset-2 break-all"
                >
                  {selectedNode.id}
                </a>
              </div>
            )}

            {selectedNode.id && selectedNode.id.startsWith("MESH:") && (
              <div className="flex items-start space-x-2">
                <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                  MeSH ID:
                </span>
                <a
                  href={`https://meshb.nlm.nih.gov/record/ui?ui=${
                    selectedNode.id.split(":")[1]
                  }`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 hover:text-blue-800 text-sm underline decoration-2 underline-offset-2 break-all"
                >
                  {selectedNode.id}
                </a>
              </div>
            )}

            {Object.entries(selectedNode)
              .filter(
                ([key]) =>
                  ![
                    "id",
                    "name",
                    "type",
                    "symbol",
                    "aliases",
                    "uniprot_id",
                    "x",
                    "y",
                    "fx",
                    "fy",
                    "index",
                    "vx",
                    "vy",
                  ].includes(key),
              )
              .map(([key, value]) => (
                <div key={key} className="flex items-start space-x-2">
                  <span className="text-sm font-medium text-gray-700 flex-shrink-0 capitalize">
                    {key.replace(/_/g, " ")}:
                  </span>
                  <span className="text-sm text-gray-900 break-words">
                    {typeof value === "object"
                      ? JSON.stringify(value, null, 2)
                      : String(value)}
                  </span>
                </div>
              ))}

            <div className="flex items-start space-x-2">
              <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                Relations:
              </span>
              {connectionCountLoading ? (
                <span className="text-sm text-gray-900">Loading…</span>
              ) : connectionCounts &&
                Object.keys(connectionCounts).length > 0 ? (
                <span className="flex flex-wrap gap-1">
                  {Object.entries(connectionCounts)
                    .sort(([, a], [, b]) => b - a)
                    .map(([relType, count]) => (
                      <span
                        key={relType}
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700"
                      >
                        {relType}: {count}
                      </span>
                    ))}
                </span>
              ) : (
                <span className="text-sm text-gray-900">0</span>
              )}
            </div>

            {(() => {
              const isExpanded = Boolean(
                expandedNodes && expandedNodes.has(selectedNode.id),
              );

              if (isExpanded && onNodeCollapse) {
                return (
                  <button
                    onClick={() => onNodeCollapse(selectedNode)}
                    className="w-full py-2 px-4 rounded-lg font-medium text-sm transition-colors flex items-center justify-center space-x-2 bg-red-600 hover:bg-red-700 text-white"
                    title="Hide entities and relations revealed by expanding this entity"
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
                        d="M20 12H4"
                      />
                    </svg>
                    <span>Collapse Entity</span>
                  </button>
                );
              }

              if (!onNodeExpand) return null;

              return (
                <button
                  onClick={() => onNodeExpand(selectedNode)}
                  disabled={isExpanded}
                  className={`w-full py-2 px-4 rounded-lg font-medium text-sm transition-colors flex items-center justify-center space-x-2 ${
                    isExpanded
                      ? "bg-gray-100 text-gray-500 cursor-not-allowed"
                      : "bg-purple-600 hover:bg-purple-700 text-white"
                  }`}
                  title={
                    isExpanded
                      ? "Entity already expanded"
                      : "Show adjacent entities and relations"
                  }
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
                      d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                    />
                  </svg>
                  <span>{isExpanded ? "Already Expanded" : "Expand Entity"}</span>
                </button>
              );
            })()}
          </div>
        </div>
      )}

      {selectedEdge && (
        <div className="absolute top-4 left-4 bg-white shadow-xl rounded-lg border border-gray-300 max-w-md min-w-[320px] max-h-[calc(100vh-2rem)] overflow-hidden z-20 sm:max-w-sm sm:min-w-[280px] md:left-4 sm:left-2 animate-in slide-in-from-left-2 duration-200">
          <div className="bg-gradient-to-r from-green-50 to-emerald-50 px-4 py-3 border-b border-gray-200">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-semibold text-gray-900">
                Relationship
              </h3>
              <button
                onClick={clearEdgeSelection}
                className="p-1 text-gray-400 hover:text-gray-600 hover:bg-white rounded-full transition-colors"
                aria-label="Close panel"
              >
                <svg
                  className="w-5 h-5"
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
            </div>
          </div>

          <div className="p-4 space-y-4 max-h-80 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-gray-100">
            <div className="bg-gray-50 rounded-lg p-3">
              <div className="flex items-center space-x-2 text-sm">
                <span
                  className="font-medium text-gray-900 truncate"
                  title={
                    data.nodes.find((n) => n.id === selectedEdge.source)?.name
                  }
                >
                  {data.nodes.find((n) => n.id === selectedEdge.source)?.name}
                </span>
                <span>-</span>
                <span
                  className="font-medium text-gray-900 truncate"
                  title={
                    data.nodes.find((n) => n.id === selectedEdge.target)?.name
                  }
                >
                  {data.nodes.find((n) => n.id === selectedEdge.target)?.name}
                </span>
              </div>
            </div>

            {/* Relationship Type(s) - a collapsed edge joins multiple
                relation types with MERGED_TYPE_SEPARATOR; split them back
                out into individual badges here. */}
            {selectedEdge.type && (
              <div className="flex items-start space-x-2">
                <span className="text-sm font-medium text-gray-700 flex-shrink-0">
                  Type:
                </span>
                <span className="flex flex-wrap gap-1">
                  {selectedEdge.type
                    .split(MERGED_TYPE_SEPARATOR)
                    .map((relType) => (
                      <span
                        key={relType}
                        className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium text-white"
                        style={{ backgroundColor: getEdgeColor(relType) }}
                      >
                        {relType}
                      </span>
                    ))}
                </span>
              </div>
            )}

            {selectedEdge.docs && selectedEdge.docs.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center space-x-2">
                  <span className="text-sm font-medium text-gray-700">
                    Supporting Evidence:
                  </span>
                  <span className="text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded-full">
                    {selectedEdge.docs.length}{" "}
                    {selectedEdge.docs.length === 1 ? "document" : "documents"}
                  </span>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {selectedEdge.docs
                    .sort((a, b) => b.score - a.score)
                    .slice(0, docsToShow)
                    .map((doc, idx) => (
                      <div
                        key={idx}
                        className="bg-blue-50 rounded-md p-3 border border-blue-200"
                      >
                        <div className="flex items-start justify-between space-x-2">
                          <div className="flex-1 min-w-0">
                            <a
                              href={`https://pubmed.ncbi.nlm.nih.gov/${doc.doc_id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-700 hover:text-blue-900 font-medium text-sm underline decoration-2 underline-offset-2 break-all"
                            >
                              PubMed: {doc.doc_id}
                            </a>
                            <div className="flex items-center space-x-2 mt-1">
                              <span className="text-xs text-gray-600">
                                Confidence Score:
                              </span>
                              <div className="flex items-center space-x-1">
                                <div className="w-16 h-2 bg-gray-200 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-gradient-to-r from-red-500 via-yellow-400 to-green-500 transition-all duration-300"
                                    style={{
                                      clipPath: `inset(0 ${
                                        100 - Math.min(100, doc.score * 100)
                                      }% 0 0)`,
                                    }}
                                  />
                                </div>
                                <span className="text-xs font-medium text-gray-700">
                                  {doc.score.toFixed(3)}
                                </span>
                              </div>
                            </div>
                          </div>
                          <button
                            onClick={() =>
                              navigator.clipboard?.writeText(
                                `https://pubmed.ncbi.nlm.nih.gov/${doc.doc_id}`,
                              )
                            }
                            className="flex-shrink-0 p-1 text-gray-400 hover:text-gray-600 rounded transition-colors"
                            title="Copy link"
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
                                d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                              />
                            </svg>
                          </button>
                        </div>
                      </div>
                    ))}

                  {selectedEdge.docs.length > docsToShow && (
                    <button
                      onClick={() => setDocsToShow((prev) => prev + 20)}
                      className="w-full py-2 px-4 bg-blue-50 hover:bg-blue-100 text-blue-700 font-medium text-sm rounded-md border border-blue-200 transition-colors"
                    >
                      Show More ({selectedEdge.docs.length - docsToShow} left)
                    </button>
                  )}
                </div>
              </div>
            )}

            {(!selectedEdge.docs || selectedEdge.docs.length === 0) && (
              <div className="text-sm text-gray-500 italic bg-gray-50 rounded-md p-3 text-center">
                No supporting documents available for this relationship
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
