"use server";

import { getNodeTotalConnectionCount as fetchNodeTotalConnectionCount } from "@/lib/search";

export async function getNodeTotalConnectionCount(
  nodeId: string,
): Promise<number> {
  try {
    return await fetchNodeTotalConnectionCount(nodeId);
  } catch (error) {
    console.error("Error fetching node total connection count:", error);
    throw new Error(
      "Failed to fetch node total connection count. Database connection error.",
    );
  }
}
