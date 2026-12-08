"use server";

import { getNodeFilteredConnectionCount as fetchNodeFilteredConnectionCount } from "@/lib/search";

export async function getNodeFilteredConnectionCount(
  nodeId: string,
  speciesFilter?: string[],
  nodeTypesFilter?: string[],
  minScoreFilter?: number,
  maxScoreFilter?: number,
): Promise<number> {
  try {
    return await fetchNodeFilteredConnectionCount(
      nodeId,
      speciesFilter,
      nodeTypesFilter,
      minScoreFilter,
      maxScoreFilter,
    );
  } catch (error) {
    console.error("Error fetching node filtered connection count:", error);
    throw new Error(
      "Failed to fetch node filtered connection count. Database connection error.",
    );
  }
}
