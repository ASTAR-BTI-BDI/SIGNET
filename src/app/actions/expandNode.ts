"use server";

import type { D3GraphData } from "@/types";
import { fetchGraphDataD3 } from "@/lib/search";

export async function expandNode(
  nodeId: string,
  limit: number = 10,
  speciesFilter?: string[],
  nodeTypesFilter?: string[],
  minScoreFilter?: number,
  maxScoreFilter?: number
): Promise<D3GraphData> {
  try {
    const data = await fetchGraphDataD3(
      nodeId,
      limit,
      speciesFilter,
      nodeTypesFilter,
      minScoreFilter,
      maxScoreFilter
    );

    return data;
  } catch (error) {
    console.error("Error expanding node:", error);
    throw new Error("Failed to expand node. Database connection error.");
  }
}
