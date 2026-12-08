import neo4j from "neo4j-driver";
import type {
  NodeSearchResult,
  EdgeData,
  D3GraphData,
  SearchResultsWithTotal,
  DriverGene,
  RepurposeCandidate,
  RepurposeMode,
} from "@/types";
import { MAX_MULTI_NODE_SEARCH_TERMS } from "@/types/graph";

function generateEdgeId(
  sourceId: string,
  targetId: string,
  relType: string,
): string {
  return `${[sourceId, targetId].sort().join("-")}-${relType}`;
}

// Name of the fulltext index covering Gene/Chemical/Disease symbol, name, and aliases
const ENTITY_SEARCH_INDEX = "entitySearch";

// Escapes Lucene special characters and builds a safe fulltext query string
// from raw user input. Returns null if there are no usable tokens.
function buildLuceneQuery(searchTerm: string): string | null {
  const LUCENE_SPECIAL_CHARS = /[+\-&|!(){}[\]^"~*?:\\/]/g;
  // Below this length, wildcard prefix terms (e.g. "2*") become an
  // unbounded scan that matches unrelated tokens, so use an exact term
  // instead. This also mirrors the index's own hyphen-tokenization: "IL-2"
  // is indexed as two separate terms "il" and "2", not as one "il-2" term.
  const MIN_WILDCARD_LENGTH = 3;
  // A run of letters directly followed by a run of digits (or vice versa)
  // within one token, e.g. "interleukin2" -> ["interleukin", "2"]. Lets a
  // concatenated query still match source data stored with a separating
  // space, e.g. "interleukin 2", without altering single-token symbol
  // matches like "FOXP3" (still tried unsplit first).
  const LETTER_DIGIT_BOUNDARY = /(?<=[a-zA-Z])(?=[0-9])|(?<=[0-9])(?=[a-zA-Z])/;
  const isAlpha = (s: string) => /^[a-zA-Z]+$/.test(s);
  const isDigits = (s: string) => /^[0-9]+$/.test(s);

  const escapeAndTerm = (part: string): string => {
    const escaped = part.replace(LUCENE_SPECIAL_CHARS, "\\$&").toLowerCase();
    // Wildcard terms bypass the analyzer, so lowercasing is done manually above.
    return escaped.length < MIN_WILDCARD_LENGTH ? escaped : `${escaped}*`;
  };

  const tokenClause = (token: string): string => {
    const primary = escapeAndTerm(token);
    const parts = token.split(LETTER_DIGIT_BOUNDARY).filter(Boolean);
    if (parts.length < 2) return primary;

    // Also try the token as separate letter/digit runs AND-ed together, as
    // a fallback alongside (not instead of) the unsplit match.
    const splitClause = parts.map(escapeAndTerm).join(" AND ");
    return `(${primary} OR (${splitClause}))`;
  };

  // Split on whitespace and hyphens so a query like "IL-2" is tokenized the
  // same way the fulltext index tokenized the stored "IL-2" alias. Track
  // whether each token was preceded by a hyphen (vs whitespace/start),
  // since the two need different fallback handling below.
  const matches = [...searchTerm.trim().matchAll(/([\s-]*)([^\s-]+)/g)];
  if (matches.length === 0) return null;
  const tokens = matches.map((m) => m[2]);
  const precededByHyphen = matches.map((m) => m[1].includes("-"));

  const queryTokens: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const current = tokens[i];
    const next = tokens[i + 1];

    // An adjacent letter-run/digit-run pair separated by whitespace, e.g.
    // "cd" "40": also try them concatenated as a single wildcard, alongside
    // matching them as separate terms. Mirrors source data stored with no
    // separator at all (e.g. symbol "CD40"), the reverse of the split-token
    // case above. Only applies across whitespace, not a hyphen - a hyphen
    // pair like "IL-2" already has its own alias-match path (above), and
    // concatenating it too (e.g. into "il2*") pulls in unrelated symbols
    // like IL20/IL21/IL2RA that happen to share the "il2" prefix.
    if (
      next &&
      !precededByHyphen[i + 1] &&
      ((isAlpha(current) && isDigits(next)) ||
        (isDigits(current) && isAlpha(next)))
    ) {
      const concatenated = escapeAndTerm(current + next);
      const separate = `${tokenClause(current)} AND ${tokenClause(next)}`;
      queryTokens.push(`(${concatenated} OR (${separate}))`);
      i++; // consume both tokens
      continue;
    }

    queryTokens.push(tokenClause(current));
  }

  // AND-combine tokens so multi-word queries (full gene names) narrow correctly.
  return queryTokens.join(" AND ");
}

// Builds a fuzzy fallback query using Lucene's ~ operator, used only when
// buildLuceneQuery's exact/prefix/alias query finds nothing (e.g. a typo).
// Edit distance scales with token length, mirroring Elasticsearch's "AUTO"
// fuzziness convention: too short to be meaningful below 3 chars, 1 edit
// for 3-5 chars, 2 edits above (Lucene's own maximum).
function buildFuzzyLuceneQuery(searchTerm: string): string | null {
  const LUCENE_SPECIAL_CHARS = /[+\-&|!(){}[\]^"~*?:\\/]/g;

  const tokens = searchTerm
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;

  const queryTokens = tokens.map((token) => {
    const escaped = token.replace(LUCENE_SPECIAL_CHARS, "\\$&").toLowerCase();
    if (escaped.length < 3) return escaped;
    const editDistance = escaped.length <= 5 ? 1 : 2;
    // Fuzzy terms bypass the analyzer too, so lowercasing is done manually above.
    return `${escaped}~${editDistance}`;
  });

  return queryTokens.join(" AND ");
}

const driver = neo4j.driver(
  process.env.NEO4J_URI!,
  neo4j.auth.basic(process.env.NEO4J_USER!, process.env.NEO4J_PASSWORD!),
);

export async function fetchGraphDataD3(
  centralNode: string = "MESH:C017251",
  limit: number = 10,
  speciesFilter?: string[],
  nodeTypesFilter?: string[],
  minScoreFilter?: number,
  maxScoreFilter?: number,
): Promise<D3GraphData> {
  const validatedLimit = Math.max(1, Math.min(limit, 100));

  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  const nodesMap = new Map<string, NodeSearchResult>();
  const edges: EdgeData[] = [];

  try {
    const result = await session.run(
      `MATCH (c:Gene|Chemical|Disease {id: $centralNodeName})

OPTIONAL MATCH (c:Gene)-[:BELONGS_TO]->(c_taxon:Taxonomy)
WITH c, c_taxon

// Find adjacent nodes and collapse parallel relationships between the same
// pair up front, before doing any per-neighbor lookups. Hub nodes can have
// many parallel relationships (e.g. multiple supporting docs) between the
// same pair, so grouping first means the taxonomy lookup below runs once
// per distinct neighbor instead of once per relationship.
OPTIONAL MATCH (c)-[r]-(adjacent:Gene|Chemical|Disease)
WHERE ($nodeTypesFilter IS NULL OR (adjacent IS NULL OR labels(adjacent)[0] IN $nodeTypesFilter))
  AND ($minScoreFilter IS NULL OR (r IS NULL OR r.score >= $minScoreFilter))
  AND ($maxScoreFilter IS NULL OR (r IS NULL OR r.score <= $maxScoreFilter))
WITH c, c_taxon, type(r) AS rel_type, adjacent, collect(properties(r)) AS rels

OPTIONAL MATCH (adjacent:Gene)-[:BELONGS_TO]->(adj_taxon:Taxonomy)
WITH c, c_taxon, rel_type, adjacent, adj_taxon, rels
WHERE (adjacent IS NULL OR (adjacent:Chemical|Disease) OR (adjacent:Gene AND ($speciesFilter IS NULL OR adj_taxon.name IN $speciesFilter)))
ORDER BY CASE WHEN rel_type = 'Association' THEN 1 ELSE 0 END, size(rels) DESC

RETURN c, c_taxon.name AS c_tax_name, rel_type, adjacent, adj_taxon.name AS adjacent_tax_name, rels
LIMIT $limit`,
      {
        centralNodeName: centralNode,
        speciesFilter:
          speciesFilter && speciesFilter.length > 0 ? speciesFilter : null,
        nodeTypesFilter:
          nodeTypesFilter && nodeTypesFilter.length > 0
            ? nodeTypesFilter
            : null,
        minScoreFilter:
          minScoreFilter !== undefined && minScoreFilter !== null
            ? minScoreFilter
            : null,
        maxScoreFilter:
          maxScoreFilter !== undefined && maxScoreFilter !== null
            ? maxScoreFilter
            : null,
        limit: neo4j.int(validatedLimit),
      },
    );

    for (const record of result.records) {
      const a = record.get("c");
      const b = record.get("adjacent");
      const relType = record.get("rel_type");
      const rels = record.get("rels");
      const cTaxName = record.get("c_tax_name");
      const adjTaxName = record.get("adjacent_tax_name");

      const aId = a.identity.toString();

      const aPropsWithoutTaxId = { ...a.properties };
      delete aPropsWithoutTaxId.tax_id;
      if (!nodesMap.has(aId)) {
        nodesMap.set(aId, {
          id: a.properties.id || aId,
          type: a.labels[0],
          ...aPropsWithoutTaxId,
          ...(a.labels[0] === "Gene" && cTaxName && { taxon: cTaxName }),
        });
      }

      // Only process adjacent node and relationship if they exist. rels can
      // be an empty array when every relationship instance between this pair
      // was filtered out by the score range above, so require at least one.
      if (b && relType && rels && rels.length > 0) {
        const bId = b.identity.toString();
        const bPropsWithoutTaxId = { ...b.properties };
        delete bPropsWithoutTaxId.tax_id;

        if (!nodesMap.has(bId)) {
          nodesMap.set(bId, {
            id: b.properties.id || bId,
            type: b.labels[0],
            ...bPropsWithoutTaxId,
            ...(b.labels[0] === "Gene" && adjTaxName && { taxon: adjTaxName }),
          });
        }

        edges.push({
          id: generateEdgeId(
            a.properties.id || aId,
            b.properties.id || bId,
            relType,
          ),
          source: a.properties.id || aId,
          target: b.properties.id || bId,
          type: relType,
          docs: rels,
        });
      }
    }

    return {
      nodes: Array.from(nodesMap.values()),
      links: edges,
    };
  } finally {
    await session.close();
  }
}
// Get the number of connections (relationships) a node has to Gene/Chemical/Disease
// nodes, grouped by relationship type
export async function getNodeConnectionCount(
  nodeId: string,
): Promise<Record<string, number>> {
  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const result = await session.run(
      `MATCH (c:Gene|Chemical|Disease {id: $nodeId})-[r]-(n:Gene|Chemical|Disease)
       RETURN type(r) AS relType, count(DISTINCT n) AS connectionCount`,
      { nodeId },
    );

    const counts: Record<string, number> = {};
    for (const record of result.records) {
      counts[record.get("relType")] = record.get("connectionCount").toNumber();
    }
    return counts;
  } finally {
    await session.close();
  }
}

// Get the total number of connections a node has, summed across relationship
// types (matching the per-type breakdown shown in the node popup). Neighbors
// linked by more than one relationship type are counted once per type.
export async function getNodeTotalConnectionCount(
  nodeId: string,
): Promise<number> {
  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const result = await session.run(
      `MATCH (c:Gene|Chemical|Disease {id: $nodeId})-[r]-(n:Gene|Chemical|Disease)
       WITH type(r) AS relType, count(DISTINCT n) AS connectionCount
       RETURN sum(connectionCount) AS total`,
      { nodeId },
    );

    if (result.records.length === 0) return 0;
    return result.records[0].get("total").toNumber();
  } finally {
    await session.close();
  }
}

// Get the total number of connections a node has that match the given
// species/node-type/score filters (the same filters `fetchGraphDataD3`
// applies), so the UI can show "x of y" against the unfiltered total above.
export async function getNodeFilteredConnectionCount(
  nodeId: string,
  speciesFilter?: string[],
  nodeTypesFilter?: string[],
  minScoreFilter?: number,
  maxScoreFilter?: number,
): Promise<number> {
  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const result = await session.run(
      `MATCH (c:Gene|Chemical|Disease {id: $nodeId})-[r]-(n:Gene|Chemical|Disease)
       WHERE ($nodeTypesFilter IS NULL OR labels(n)[0] IN $nodeTypesFilter)
         AND ($minScoreFilter IS NULL OR r.score >= $minScoreFilter)
         AND ($maxScoreFilter IS NULL OR r.score <= $maxScoreFilter)
       OPTIONAL MATCH (n:Gene)-[:BELONGS_TO]->(n_taxon:Taxonomy)
       WITH type(r) AS relType, n, n_taxon
       WHERE NOT n:Gene OR $speciesFilter IS NULL OR n_taxon.name IN $speciesFilter
       WITH relType, count(DISTINCT n) AS connectionCount
       RETURN sum(connectionCount) AS total`,
      {
        nodeId,
        speciesFilter:
          speciesFilter && speciesFilter.length > 0 ? speciesFilter : null,
        nodeTypesFilter:
          nodeTypesFilter && nodeTypesFilter.length > 0
            ? nodeTypesFilter
            : null,
        minScoreFilter:
          minScoreFilter !== undefined && minScoreFilter !== null
            ? minScoreFilter
            : null,
        maxScoreFilter:
          maxScoreFilter !== undefined && maxScoreFilter !== null
            ? maxScoreFilter
            : null,
      },
    );

    if (result.records.length === 0) return 0;
    const total = result.records[0].get("total");
    return total === null ? 0 : total.toNumber();
  } finally {
    await session.close();
  }
}

export async function getAvailableNodeTypes(): Promise<string[]> {
  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const result = await session.run(
      `MATCH (n:Gene|Chemical|Disease)
       RETURN DISTINCT labels(n) AS nodeLabels
       ORDER BY labels(n)`,
    );

    const nodeTypes = new Set<string>();
    result.records.forEach((record) => {
      const labels = record.get("nodeLabels") as string[];
      labels.forEach((label) => {
        if (label === "Gene" || label === "Chemical" || label === "Disease") {
          nodeTypes.add(label);
        }
      });
    });

    return Array.from(nodeTypes).sort();
  } finally {
    await session.close();
  }
}

export async function getAvailableSpecies(): Promise<string[]> {
  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const result = await session.run(
      `MATCH (taxon:Taxonomy)
       RETURN DISTINCT taxon.name AS species
       ORDER BY 
         CASE taxon.name
           WHEN 'Homo sapiens' THEN 1
           WHEN 'Mus musculus' THEN 2
           WHEN 'Drosophila melanogaster' THEN 3
           WHEN 'Arabidopsis thaliana' THEN 4
           WHEN 'Danio rerio' THEN 5
           WHEN 'Caenorhabditis elegans' THEN 6
           WHEN 'Saccharomyces cerevisiae' THEN 7
           WHEN 'Escherichia coli' THEN 8
           WHEN 'Rattus norvegicus' THEN 9
           WHEN 'Gallus gallus' THEN 10
           ELSE 11
         END,
         taxon.name`,
    );

    const species = result.records
      .map((record) => record.get("species"))
      .filter((species) => species && species.trim() !== "");

    return species;
  } finally {
    await session.close();
  }
}

export async function searchNodesByName(
  searchTerm: string,
  limit: number = 50,
  speciesFilter: string[] = [],
  nodeTypeFilter: string[] = [],
  offset: number = 0,
): Promise<SearchResultsWithTotal> {
  const validatedLimit = Math.max(1, Math.min(limit, 50));
  const validatedOffset = Math.max(0, offset);

  const trimmedTerm = searchTerm.trim();
  if (trimmedTerm.length === 0) {
    return { results: [], totalCount: 0, hasMore: false };
  }
  const luceneQuery = buildLuceneQuery(trimmedTerm);

  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const countCypher = `CALL {
  CALL db.index.fulltext.queryNodes($indexName, $luceneQuery) YIELD node, score
  WHERE node:Gene OR node:Chemical OR node:Disease
  RETURN node AS n, score AS ftScore

  UNION

  MATCH (n)
  WHERE (n:Gene OR n:Chemical OR n:Disease)
    AND toLower(n.id) CONTAINS toLower($searchTerm)
  RETURN n, 0.0 AS ftScore
}
WITH n, max(ftScore) AS ftScore
WHERE ($nodeTypeFilter IS NULL OR labels(n)[0] IN $nodeTypeFilter)

OPTIONAL MATCH (n:Gene)-[:BELONGS_TO]->(taxon:Taxonomy)

WITH n, taxon
WHERE (n:Chemical|Disease) OR (n:Gene AND (taxon IS NULL OR $speciesFilter IS NULL OR taxon.name IN $speciesFilter))

RETURN count(DISTINCT n) AS totalCount`;

    const countParams = (query: string | null) => ({
      searchTerm: trimmedTerm,
      luceneQuery: query,
      indexName: ENTITY_SEARCH_INDEX,
      speciesFilter:
        speciesFilter && speciesFilter.length > 0 ? speciesFilter : null,
      nodeTypeFilter:
        nodeTypeFilter && nodeTypeFilter.length > 0 ? nodeTypeFilter : null,
    });

    const countResult = await session.run(
      countCypher,
      countParams(luceneQuery),
    );
    let totalCount = countResult.records[0]?.get("totalCount")?.toNumber() || 0;
    let effectiveLuceneQuery = luceneQuery;

    // Fall back to a fuzzy (edit-distance) match only if the exact query
    // found nothing - e.g. the user made a typo like "FOPX3".
    if (totalCount === 0) {
      const fuzzyLuceneQuery = buildFuzzyLuceneQuery(trimmedTerm);
      if (fuzzyLuceneQuery) {
        const fuzzyCountResult = await session.run(
          countCypher,
          countParams(fuzzyLuceneQuery),
        );
        const fuzzyCount =
          fuzzyCountResult.records[0]?.get("totalCount")?.toNumber() || 0;
        if (fuzzyCount > 0) {
          totalCount = fuzzyCount;
          effectiveLuceneQuery = fuzzyLuceneQuery;
        }
      }
    }

    const adjustedOffset =
      validatedOffset > totalCount
        ? totalCount - (totalCount % 50)
        : validatedOffset;

    const result = await session.run(
      `CALL {
  CALL db.index.fulltext.queryNodes($indexName, $luceneQuery) YIELD node, score
  WHERE node:Gene OR node:Chemical OR node:Disease
  RETURN node AS n, score AS ftScore

  UNION

  MATCH (n)
  WHERE (n:Gene OR n:Chemical OR n:Disease)
    AND toLower(n.id) CONTAINS toLower($searchTerm)
  RETURN n, 0.0 AS ftScore
}
WITH n, max(ftScore) AS ftScore
WHERE ($nodeTypeFilter IS NULL OR labels(n)[0] IN $nodeTypeFilter)

OPTIONAL MATCH (n:Gene)-[:BELONGS_TO]->(taxon:Taxonomy)

WITH n, taxon, ftScore
WHERE (n:Chemical|Disease) OR (n:Gene AND (taxon IS NULL OR $speciesFilter IS NULL OR taxon.name IN $speciesFilter))

RETURN n, taxon.name AS taxon_name
ORDER BY
  CASE taxon.name
    WHEN 'Homo sapiens' THEN 1
    WHEN 'Mus musculus' THEN 2
    WHEN 'Drosophila melanogaster' THEN 3
    WHEN 'Arabidopsis thaliana' THEN 4
    WHEN 'Danio rerio' THEN 5
    WHEN 'Caenorhabditis elegans' THEN 6
    WHEN 'Saccharomyces cerevisiae' THEN 7
    WHEN 'Escherichia coli' THEN 8
    WHEN 'Rattus norvegicus' THEN 9
    WHEN 'Gallus gallus' THEN 10
    ELSE 11
  END,
  CASE
    WHEN toLower(n.id) = toLower($searchTerm) THEN 0
    WHEN toLower(n.symbol) = toLower($searchTerm) THEN 1
    WHEN toLower(n.name) = toLower($searchTerm) THEN 2
    WHEN any(a IN coalesce(n.aliases, []) WHERE toLower(a) = toLower($searchTerm)) THEN 3
    WHEN toLower(n.id) STARTS WITH toLower($searchTerm) THEN 4
    WHEN toLower(n.symbol) STARTS WITH toLower($searchTerm) THEN 5
    WHEN toLower(n.name) STARTS WITH toLower($searchTerm) THEN 6
    WHEN any(a IN coalesce(n.aliases, []) WHERE toLower(a) STARTS WITH toLower($searchTerm)) THEN 7
    ELSE 8
  END,
  size(n.symbol),
  size(n.name),
  size(n.id),
  ftScore DESC,
  n.id
SKIP $offset
LIMIT $limit`,
      {
        searchTerm: trimmedTerm,
        luceneQuery: effectiveLuceneQuery,
        indexName: ENTITY_SEARCH_INDEX,
        limit: neo4j.int(validatedLimit),
        offset: neo4j.int(adjustedOffset),
        speciesFilter:
          speciesFilter && speciesFilter.length > 0 ? speciesFilter : null,
        nodeTypeFilter:
          nodeTypeFilter && nodeTypeFilter.length > 0 ? nodeTypeFilter : null,
      },
    );

    const nodes: NodeSearchResult[] = result.records.map((record) => {
      const node = record.get("n");
      const taxonName = record.get("taxon_name");

      return {
        id: node.properties.id,
        type: node.labels[0] || "Unknown",
        name: node.properties.name,
        taxon: taxonName,
        ...node.properties,
      };
    });

    const hasMore = validatedOffset + validatedLimit < totalCount;

    return {
      results: nodes,
      totalCount,
      hasMore,
    };
  } finally {
    await session.close();
  }
}

// Generates all unique pairs from a list, used to run one shortestPath
// search per pair of queried nodes (see fetchMultiNodeGraphDataD3 below).
function getPairs<T>(items: T[]): [T, T][] {
  const pairs: [T, T][] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      pairs.push([items[i], items[j]]);
    }
  }
  return pairs;
}

export async function fetchMultiNodeGraphDataD3(
  searchTerms: string[],
): Promise<D3GraphData> {
  const validatedSearchTerms = Array.from(new Set(searchTerms)).slice(
    0,
    MAX_MULTI_NODE_SEARCH_TERMS,
  );

  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  const nodesMap = new Map<string, NodeSearchResult>();
  // Keyed by edge id (not a plain array) because the fallback pass below can
  // re-match a pair that was already directly connected in the first pass
  // (e.g. a 3rd query node forces a shortest-path search that re-pulls edges
  // among an already-connected pair too) - keying avoids duplicate edges.
  const edgesMap = new Map<string, EdgeData>();

  try {
    // First, try to find direct connections between the nodes
    const result = await session.run(
      `MATCH (c:Gene|Chemical|Disease)-[r]-(adjacent:Gene|Chemical|Disease)

WHERE c.id IN $searchTerms AND adjacent.id IN $searchTerms
AND id(c) < id(adjacent)
OPTIONAL MATCH (c:Gene)-[:BELONGS_TO]->(c_taxon:Taxonomy)
OPTIONAL MATCH (adjacent:Gene)-[:BELONGS_TO]->(adj_taxon:Taxonomy)

RETURN c, c_taxon.name AS c_tax_name, type(r) AS rel_type, adjacent, adj_taxon.name AS adjacent_tax_name, collect(properties(r)) AS rels
ORDER BY size(rels) DESC`,
      {
        searchTerms: validatedSearchTerms,
      },
    );

    for (const record of result.records) {
      const a = record.get("c");
      const b = record.get("adjacent");
      const relType = record.get("rel_type");
      const rels = record.get("rels");
      const cTaxName = record.get("c_tax_name");
      const adjTaxName = record.get("adjacent_tax_name");

      const aId = a.identity.toString();

      const aPropsWithoutTaxId = { ...a.properties };
      delete aPropsWithoutTaxId.tax_id;

      if (!nodesMap.has(aId)) {
        nodesMap.set(aId, {
          id: a.properties.id || aId,
          type: a.labels[0],
          ...aPropsWithoutTaxId,
          ...(a.labels[0] === "Gene" && cTaxName && { taxon: cTaxName }),
        });
      }

      if (b && relType && rels) {
        const bId = b.identity.toString();
        const bPropsWithoutTaxId = { ...b.properties };
        delete bPropsWithoutTaxId.tax_id;

        if (!nodesMap.has(bId)) {
          nodesMap.set(bId, {
            id: b.properties.id || bId,
            type: b.labels[0],
            ...bPropsWithoutTaxId,
            ...(b.labels[0] === "Gene" && adjTaxName && { taxon: adjTaxName }),
          });
        }

        const edgeId = generateEdgeId(
          a.properties.id || aId,
          b.properties.id || bId,
          relType,
        );
        edgesMap.set(edgeId, {
          id: edgeId,
          source: a.properties.id || aId,
          target: b.properties.id || bId,
          type: relType,
          docs: rels,
        });
      }
    }

    // The direct-connections query above only returns a queried node if it
    // has a direct edge to ANOTHER queried node - a node with no direct edge
    // to any of the others never appears as `c` or `adjacent`, so it's
    // simply missing from nodesMap even when some other pair among the
    // query set is directly connected. So the right check here is whether
    // every queried node was covered, not whether zero edges were found.
    const coveredIds = new Set(Array.from(nodesMap.values()).map((n) => n.id));
    const allTermsCovered = validatedSearchTerms.every((id) =>
      coveredIds.has(id),
    );

    // If some queried node(s) weren't reached above, fall back to shortest
    // paths. For each pair of queried nodes, find the shortest path between
    // them, then union all of those paths' nodes into one subgraph. This is
    // a standard 2-approximation of the (NP-hard) Steiner tree problem of
    // "the smallest subgraph connecting all queried nodes" - cheap to
    // compute in plain Cypher, at the cost of not being the true minimum.
    // It degenerates to the original single shortestPath call when there
    // are exactly 2 queried nodes (one pair).
    if (!allTermsCovered && validatedSearchTerms.length >= 2) {
      const pairs = getPairs(validatedSearchTerms);
      const pathResult = await session.run(
        `UNWIND $pairs AS pair
         MATCH (start:Gene|Chemical|Disease {id: pair[0]}),
               (end:Gene|Chemical|Disease {id: pair[1]})
         WHERE start <> end
         MATCH path = shortestPath((start)-[*..6]-(end))
         WHERE all(node IN nodes(path) WHERE node:Gene OR node:Chemical OR node:Disease)

         WITH collect(nodes(path)) AS pathNodeLists
         UNWIND pathNodeLists AS pathNodes
         UNWIND pathNodes AS node
         WITH collect(DISTINCT node.id) AS pathNodeIds

         MATCH (c:Gene|Chemical|Disease)-[r]-(adjacent:Gene|Chemical|Disease)

WHERE c.id IN pathNodeIds AND adjacent.id IN pathNodeIds
AND id(c) < id(adjacent)
OPTIONAL MATCH (c:Gene)-[:BELONGS_TO]->(c_taxon:Taxonomy)
OPTIONAL MATCH (adjacent:Gene)-[:BELONGS_TO]->(adj_taxon:Taxonomy)

RETURN c, c_taxon.name AS c_tax_name, type(r) AS rel_type, adjacent, adj_taxon.name AS adjacent_tax_name, collect(properties(r)) AS rels
ORDER BY size(rels) DESC`,
        {
          pairs,
        },
      );

      for (const record of pathResult.records) {
        const a = record.get("c");
        const b = record.get("adjacent");
        const relType = record.get("rel_type");
        const rels = record.get("rels");
        const cTaxName = record.get("c_tax_name");
        const adjTaxName = record.get("adjacent_tax_name");

        const aId = a.identity.toString();
        const aPropsWithoutTaxId = { ...a.properties };
        delete aPropsWithoutTaxId.tax_id;
        if (!nodesMap.has(aId)) {
          nodesMap.set(aId, {
            id: a.properties.id || aId,
            type: a.labels[0],
            ...aPropsWithoutTaxId,
            ...(a.labels[0] === "Gene" && cTaxName && { taxon: cTaxName }),
          });
        }

        if (b && relType && rels) {
          const bId = b.identity.toString();
          const bPropsWithoutTaxId = { ...b.properties };
          delete bPropsWithoutTaxId.tax_id;

          if (!nodesMap.has(bId)) {
            nodesMap.set(bId, {
              id: b.properties.id || bId,
              type: b.labels[0],
              ...bPropsWithoutTaxId,
              ...(b.labels[0] === "Gene" &&
                adjTaxName && { taxon: adjTaxName }),
            });
          }

          const edgeId = generateEdgeId(
            a.properties.id || aId,
            b.properties.id || bId,
            relType,
          );
          edgesMap.set(edgeId, {
            id: edgeId,
            source: a.properties.id || aId,
            target: b.properties.id || bId,
            type: relType,
            docs: rels,
          });
        }
      }
    }

    return {
      nodes: Array.from(nodesMap.values()),
      links: Array.from(edgesMap.values()),
    };
  } finally {
    await session.close();
  }
}

export async function getNodesByExactIds(
  nodeIds: string[],
): Promise<NodeSearchResult[]> {
  if (!nodeIds || nodeIds.length === 0) {
    return [];
  }

  const session = driver.session({ database: process.env.NEO4J_DATABASE });

  try {
    const result = await session.run(
      `MATCH (n:Gene|Chemical|Disease)
WHERE n.id IN $nodeIds
OPTIONAL MATCH (n:Gene)-[:BELONGS_TO]->(taxon:Taxonomy)
RETURN n, taxon.name AS taxon_name
ORDER BY n.id`,
      { nodeIds },
    );

    const nodes: NodeSearchResult[] = result.records.map((record) => {
      const node = record.get("n");
      const taxonName = record.get("taxon_name");

      return {
        id: node.properties.id,
        type: node.labels[0] || "Unknown",
        name: node.properties.name,
        taxon: taxonName,
        ...node.properties,
      };
    });

    return nodes;
  } finally {
    await session.close();
  }
}

// Drug repurposing path per mode: seed -[seedRel]- Gene -[targetRel]- target.
// Labels and relation types can't be Cypher parameters, so they're
// interpolated from this fixed map only (never from user input).
const REPURPOSE_PATHS: Record<
  RepurposeMode,
  { seed: string; seedRel: string; target: string; targetRel: string }
> = {
  // Workflow 1: disease -> driver genes -> chemicals inhibiting them
  "disease-to-drug": {
    seed: "Disease",
    seedRel: "Positive_Correlation",
    target: "Chemical",
    targetRel: "Negative_Correlation",
  },
  // Workflow 2: chemical -> genes it inhibits -> diseases those genes drive
  "drug-to-disease": {
    seed: "Chemical",
    seedRel: "Negative_Correlation",
    target: "Disease",
    targetRel: "Positive_Correlation",
  },
};

function repurposePath(mode: RepurposeMode) {
  const path = REPURPOSE_PATHS[mode];
  if (!path) throw new Error(`Unknown repurposing mode: ${mode}`);
  return path;
}

// Step 1: genes linked to the seed, ranked by supporting-document count.
// Stands in for the manual "pick the genes" step; the UI lets the user
// untick genes.
export async function getRepurposeGenes(
  mode: RepurposeMode,
  seedId: string,
  species: string | null,
  limit: number,
): Promise<DriverGene[]> {
  const { seed, seedRel } = repurposePath(mode);
  const session = driver.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(
      `MATCH (s:${seed} {id: $seedId})-[r:${seedRel}]-(g:Gene)
WITH g, count(r) AS evidence
OPTIONAL MATCH (g)-[:BELONGS_TO]->(t:Taxonomy)
WITH g, evidence, t
WHERE $species IS NULL OR t.name = $species
RETURN g.id AS id, g.symbol AS symbol, g.name AS name, evidence
ORDER BY evidence DESC
LIMIT $limit`,
      {
        seedId,
        species,
        limit: neo4j.int(Math.max(1, Math.min(limit, 100))),
      },
    );
    return result.records.map((rec) => ({
      id: rec.get("id"),
      symbol: rec.get("symbol"),
      name: rec.get("name"),
      evidence: rec.get("evidence").toNumber(),
    }));
  } finally {
    await session.close();
  }
}

// Step 2: targets linked to at least `minShared` of the given genes, ranked
// by total supporting documents (unranked, common reagents like Oxygen flood
// the list). `excludeKnownOf` drops targets with a direct Negative_Correlation
// to the seed, i.e. uses the literature already reports (workflow 2, step 4).
export async function getRepurposeCandidates(
  mode: RepurposeMode,
  geneIds: string[],
  minShared: number,
  excludeKnownOf: string | null,
): Promise<RepurposeCandidate[]> {
  if (geneIds.length === 0) return [];
  const { seed, target, targetRel } = repurposePath(mode);
  const session = driver.session({ database: process.env.NEO4J_DATABASE });
  try {
    const result = await session.run(
      `MATCH (g:Gene)-[r:${targetRel}]-(c:${target})
WHERE g.id IN $geneIds
WITH c, g, count(r) AS ev
WITH c, collect(coalesce(g.symbol, g.name, g.id)) AS genes, sum(ev) AS evidence
WHERE size(genes) >= $minShared
  AND ($excludeKnownOf IS NULL
       OR NOT (c)-[:Negative_Correlation]-(:${seed} {id: $excludeKnownOf}))
RETURN c.id AS id, c.name AS name, genes, evidence
ORDER BY evidence DESC
LIMIT 200`,
      {
        geneIds,
        minShared: neo4j.int(Math.max(1, minShared)),
        excludeKnownOf,
      },
    );
    return result.records.map((rec) => ({
      id: rec.get("id"),
      name: rec.get("name"),
      genes: rec.get("genes"),
      evidence: rec.get("evidence").toNumber(),
    }));
  } finally {
    await session.close();
  }
}

// Step 3 graph: seed -> selected genes and genes -> candidates, with each
// edge's supporting documents, in the same shape the graph view renders.
export async function getRepurposeNetwork(
  mode: RepurposeMode,
  seedId: string,
  geneIds: string[],
  candidateIds: string[],
): Promise<D3GraphData> {
  const { seed, seedRel, target, targetRel } = repurposePath(mode);
  const session = driver.session({ database: process.env.NEO4J_DATABASE });
  let links: EdgeData[];
  try {
    const result = await session.run(
      `MATCH (a:${seed} {id: $seedId})-[r:${seedRel}]-(b:Gene)
WHERE b.id IN $geneIds
RETURN a.id AS source, b.id AS target, type(r) AS rel_type, collect(properties(r)) AS rels
UNION ALL
MATCH (a:Gene)-[r:${targetRel}]-(b:${target})
WHERE a.id IN $geneIds AND b.id IN $candidateIds
RETURN a.id AS source, b.id AS target, type(r) AS rel_type, collect(properties(r)) AS rels`,
      { seedId, geneIds, candidateIds },
    );
    links = result.records.map((rec) => ({
      id: generateEdgeId(rec.get("source"), rec.get("target"), rec.get("rel_type")),
      source: rec.get("source"),
      target: rec.get("target"),
      type: rec.get("rel_type"),
      docs: rec.get("rels"),
    }));
  } finally {
    await session.close();
  }
  const nodes = await getNodesByExactIds([seedId, ...geneIds, ...candidateIds]);
  return { nodes, links };
}
