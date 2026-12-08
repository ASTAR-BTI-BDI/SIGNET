"use server";

import type {
  D3GraphData,
  DriverGene,
  RepurposeCandidate,
  RepurposeMode,
} from "@/types";
import {
  getRepurposeGenes,
  getRepurposeCandidates,
  getRepurposeNetwork,
} from "@/lib/search";

export async function findRepurposeGenes(
  mode: RepurposeMode,
  seedId: string,
  species: string | null,
  limit: number,
): Promise<DriverGene[]> {
  try {
    return await getRepurposeGenes(mode, seedId, species, limit);
  } catch (error) {
    console.error("Error fetching repurposing genes:", error);
    throw new Error("Failed to fetch genes. Database connection error.");
  }
}

export async function findRepurposeCandidates(
  mode: RepurposeMode,
  geneIds: string[],
  minShared: number,
  excludeKnownOf: string | null,
): Promise<RepurposeCandidate[]> {
  try {
    return await getRepurposeCandidates(
      mode,
      geneIds,
      minShared,
      excludeKnownOf,
    );
  } catch (error) {
    console.error("Error fetching repurposing candidates:", error);
    throw new Error("Failed to fetch candidates. Database connection error.");
  }
}

export async function findRepurposeNetwork(
  mode: RepurposeMode,
  seedId: string,
  geneIds: string[],
  candidateIds: string[],
): Promise<D3GraphData> {
  try {
    return await getRepurposeNetwork(mode, seedId, geneIds, candidateIds);
  } catch (error) {
    console.error("Error fetching repurposing network:", error);
    throw new Error("Failed to fetch network. Database connection error.");
  }
}
