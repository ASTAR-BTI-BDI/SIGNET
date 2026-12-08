import type { Metadata } from "next";
import type { NodeSearchResult } from "@/types";
import {
  searchNodesByName,
  getAvailableSpecies,
  getAvailableNodeTypes,
} from "@/lib/search";
import { SearchPage } from "@/components/SearchPage";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const query = params.q as string;

  const title = query
    ? `Search: ${query} - SIGNET`
    : "Search - SIGNET";

  return {
    title,
    description: query
      ? `Search results for "${query}" in the cell signalling network database`
      : "Search for genes, chemicals, and diseases in the cell signalling network database",
  };
}
const MAX_LIMIT = 50;

export default async function SearchResultsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const query = params.q as string;

  const rawPage = params.page ? parseInt(params.page as string) : 1;
  const page = Math.max(1, isNaN(rawPage) ? 1 : rawPage);

  const offset = (page - 1) * MAX_LIMIT;
  const species = params.species as string | string[] | undefined;
  const nodeType = params.nodeType as string | string[] | undefined;
  const speciesFilter = Array.isArray(species)
    ? species
    : species
    ? [species]
    : [];
  const nodeTypeFilter = Array.isArray(nodeType)
    ? nodeType
    : nodeType
    ? [nodeType]
    : [];

  let searchResults: NodeSearchResult[] = [];
  let totalResults = 0;
  let hasMore = false;
  let availableSpecies: string[] = [];
  let availableNodeTypes: string[] = [];
  let error: string | undefined;

  try {
    availableSpecies = await getAvailableSpecies();
  } catch (err) {
    console.error("Error fetching available species:", err);
    error =
      "Failed to connect to the database. Please check your connection and try again.";
  }

  try {
    availableNodeTypes = await getAvailableNodeTypes();
  } catch (err) {
    console.error("Error fetching available node types:", err);
    if (!error) {
      error =
        "Failed to connect to the database. Please check your connection and try again.";
    }
  }

  if (query && query.trim()) {
    try {
      const searchResult = await searchNodesByName(
        query.trim(),
        MAX_LIMIT,
        speciesFilter,
        nodeTypeFilter,
        offset
      );
      searchResults = searchResult.results;
      totalResults = searchResult.totalCount;
      hasMore = searchResult.hasMore;
    } catch (err) {
      console.error("Search error:", err);
      // Handle error gracefully - results will remain empty
      if (!error) {
        error =
          "Failed to connect to the database. Please check your connection and try again.";
      }
    }
  }

  const validPage = Math.min(page, Math.ceil(totalResults / MAX_LIMIT));

  return (
    <SearchPage
      initialQuery={query || ""}
      searchResults={searchResults}
      totalResults={totalResults}
      hasMore={hasMore}
      currentPage={validPage}
      limit={MAX_LIMIT}
      availableSpecies={availableSpecies}
      selectedSpecies={speciesFilter}
      availableNodeTypes={availableNodeTypes}
      selectedNodeTypes={nodeTypeFilter}
      error={error}
    />
  );
}
