"use server";

import type { AutocompleteResult, NodeSearchResult } from "@/types";
import { searchNodesByName, getNodesByExactIds } from "@/lib/search";

export async function autocompleteSearch(
  query: string,
  limit: number = 10,
  offset: number = 0,
  nodeTypes: string[] = [],
): Promise<{ results: AutocompleteResult[]; hasMore: boolean }> {
  if (!query || query.trim().length < 2) {
    return { results: [], hasMore: false };
  }

  try {
    const { results, hasMore } = await searchNodesByName(
      query.trim(),
      limit,
      [], // No species filter for autocomplete
      nodeTypes,
      offset,
    );

    return {
      results: results.map((node: NodeSearchResult) => ({
        id: node.id,
        name: node.name,
        type: node.type,
        taxon: node.taxon,
        symbol: node.symbol,
      })),
      hasMore,
    };
  } catch (error) {
    console.error("Autocomplete search error:", error);
    return { results: [], hasMore: false };
  }
}

export async function getNodesByIds(
  nodeIds: string[],
): Promise<AutocompleteResult[]> {
  if (!nodeIds || nodeIds.length === 0) {
    return [];
  }

  try {
    const trimmedIds = nodeIds
      .map((id) => id.trim())
      .filter((id) => id.length > 0);

    if (trimmedIds.length === 0) {
      return [];
    }

    const nodes = await getNodesByExactIds(trimmedIds);

    return nodes.map((node: NodeSearchResult) => ({
      id: node.id,
      name: node.name,
      type: node.type,
      taxon: node.taxon,
      symbol: node.symbol,
    }));
  } catch (error) {
    console.error("Get nodes by names error:", error);
    return [];
  }
}
