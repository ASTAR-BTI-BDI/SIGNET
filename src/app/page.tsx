import type { Metadata } from "next";
import type { D3GraphData } from "@/types";
import {
  fetchGraphDataD3,
  fetchMultiNodeGraphDataD3,
  getAvailableSpecies,
  getAvailableNodeTypes,
  getNodesByExactIds,
} from "@/lib/search";
import { SearchForm } from "@/components/SearchForm";
import NetworkVisualization from "@/components/NetworkVisualization";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const params = await searchParams;
  const query = params.query;

  const searchQuery =
    typeof query === "string"
      ? query
      : Array.isArray(query)
      ? query[0]
      : "MESH:C017251";

  const searchQueries: string[] = searchQuery
    .split(",")
    .map((q) => q.trim())
    .filter(Boolean);

  try {
    const nodes = await getNodesByExactIds(searchQueries);

    const nodeNames = nodes.map((node) => node.name || node.id);

    const title =
      nodeNames.length > 0
        ? `${nodeNames.join(", ")} - SIGNET`
        : `${searchQuery} - SIGNET`;

    return {
      title,
      description: `Network visualisation for ${
        nodeNames.join(", ") || searchQuery
      }`,
    };
  } catch (error) {
    console.error("Error generating metadata:", error);
    return {
      title: "SIGNET",
      description: "Network visualisation for cell signalling network entities",
    };
  }
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const query = params.query;
  const limit = params.limit;
  const species = params.species;
  const nodeTypes = params.nodeTypes;
  const minScore = params.minScore;
  const maxScore = params.maxScore;

  const searchQuery =
    typeof query === "string"
      ? query
      : Array.isArray(query)
      ? query[0]
      : "MESH:C017251";
  const searchLimit =
    typeof limit === "string"
      ? parseInt(limit)
      : typeof limit === "number"
      ? limit
      : 10;

  const speciesFilter: string[] =
    typeof species === "string"
      ? species
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : Array.isArray(species)
      ? species.map((s) => s.toString().trim()).filter(Boolean)
      : [];

  const nodeTypesFilter: string[] =
    typeof nodeTypes === "string"
      ? nodeTypes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : Array.isArray(nodeTypes)
      ? nodeTypes.map((s) => s.toString().trim()).filter(Boolean)
      : [];

  const minScoreValue = typeof minScore === "string" ? minScore : undefined;
  const maxScoreValue = typeof maxScore === "string" ? maxScore : undefined;
  const parsedMinScore =
    minScoreValue !== undefined ? parseFloat(minScoreValue) : NaN;
  const parsedMaxScore =
    maxScoreValue !== undefined ? parseFloat(maxScoreValue) : NaN;
  const minScoreFilter = Number.isNaN(parsedMinScore)
    ? undefined
    : parsedMinScore;
  const maxScoreFilter = Number.isNaN(parsedMaxScore)
    ? undefined
    : parsedMaxScore;

  const searchQueries: string[] = searchQuery
    .split(",")
    .map((q) => q.trim())
    .filter(Boolean);

  const isMultiNode = searchQueries.length > 1;

  let d3Elements;
  let availableSpecies: string[] = [];
  let availableNodeTypes: string[] = [];
  let error: string | undefined;

  try {
    availableSpecies = await getAvailableSpecies();

    availableNodeTypes = await getAvailableNodeTypes();

    if (isMultiNode && searchQueries.length > 1) {
      d3Elements = await fetchMultiNodeGraphDataD3(searchQueries);
    } else {
      d3Elements = await fetchGraphDataD3(
        searchQueries[0],
        searchLimit,
        speciesFilter.length > 0 ? speciesFilter : undefined,
        nodeTypesFilter.length > 0 ? nodeTypesFilter : undefined,
        minScoreFilter,
        maxScoreFilter
      );
    }
  } catch (err) {
    console.error("Error fetching graph data:", err);
    d3Elements = { nodes: [], links: [] } satisfies D3GraphData;
    error =
      "Failed to connect to the database. Please check your connection and try again.";
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-slate-50">
      <div className="max-w-[1920px] mx-auto px-6 py-8">
        <div className="mb-8">
          <div className="bg-white rounded-2xl shadow-lg border border-slate-200/60 p-8 backdrop-blur-sm">
            <div className="mb-6">
              <h1 className="text-2xl font-bold text-slate-800 mb-2">
                Network Explorer
              </h1>
              <p className="text-slate-600">
                Search and visualise cell signalling network interactions
              </p>
            </div>
            <SearchForm
              initialQuery={searchQuery}
              initialLimit={searchLimit}
              initialSpecies={speciesFilter}
              availableSpecies={availableSpecies}
              initialNodeTypes={nodeTypesFilter}
              availableNodeTypes={availableNodeTypes}
              initialMinScore={minScoreValue ?? ""}
              initialMaxScore={maxScoreValue ?? ""}
            />
          </div>
        </div>

        <NetworkVisualization
          data={d3Elements}
          limit={searchLimit}
          speciesFilter={speciesFilter.length > 0 ? speciesFilter : undefined}
          nodeTypesFilter={
            nodeTypesFilter.length > 0 ? nodeTypesFilter : undefined
          }
          minScoreFilter={minScoreFilter}
          maxScoreFilter={maxScoreFilter}
          queriedNodeIds={searchQueries}
          availableSpecies={availableSpecies}
          availableNodeTypes={availableNodeTypes}
          error={error}
        />
      </div>
    </div>
  );
}
