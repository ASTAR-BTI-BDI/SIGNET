// Above this many queried nodes, the multi-node search's pairwise-shortest-
// path fallback (C(n,2) shortestPath searches, each up to depth 6, unioned
// into one subgraph) gets too expensive to run and too dense to read as a
// result - see fetchMultiNodeGraphDataD3 in lib/search.ts. Shared here (a
// client-safe module) so the search UI can enforce the same limit.
export const MAX_MULTI_NODE_SEARCH_TERMS = 5;

export interface DocScore {
  doc_id: string;
  score: number;
}

export interface NodeSearchResult {
  id: string;
  name: string;
  type: string;
  taxon?: string;
  symbol?: string;
  aliases?: string[];
  uniprot_id?: string;
}

export interface EdgeData {
  id: string;
  source: string;
  target: string;
  type: string;
  docs: DocScore[];
}

export interface D3GraphData {
  nodes: NodeSearchResult[];
  links: EdgeData[];
}

export interface D3NodeType extends NodeSearchResult {
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
  vx?: number;
  vy?: number;
  index?: number;
}

export interface D3LinkType {
  id: string;
  source: string | D3NodeType;
  target: string | D3NodeType;
  type: string;
  docs: DocScore[];
  index?: number;
}

export interface SearchResultsWithTotal {
  results: NodeSearchResult[];
  totalCount: number;
  hasMore: boolean;
}

export interface AutocompleteResult {
  id: string;
  name: string;
  type: string;
  taxon?: string;
  symbol?: string;
}

export interface DriverGene {
  id: string;
  symbol?: string;
  name?: string;
  evidence: number;
}

export type RepurposeMode = "disease-to-drug" | "drug-to-disease";

export interface RepurposeCandidate {
  id: string;
  name: string;
  genes: string[];
  evidence: number;
}
