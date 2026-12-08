"use server";

import { getNodeConnectionCount as fetchNodeConnectionCount } from "@/lib/search";

export async function getNodeConnectionCount(
  nodeId: string,
): Promise<Record<string, number>> {
  try {
    return await fetchNodeConnectionCount(nodeId);
  } catch (error) {
    console.error("Error fetching node connection count:", error);
    throw new Error(
      "Failed to fetch node connection count. Database connection error.",
    );
  }
}
