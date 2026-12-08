import type { Metadata } from "next";
import { getAvailableSpecies, getAvailableNodeTypes } from "@/lib/search";
import { RepurposePage } from "@/components/RepurposePage";

export const metadata: Metadata = {
  title: "Drug Repurposing - SIGNET",
  description:
    "Find existing drugs that act on multiple genes driving a disease of interest",
};

export default async function Page() {
  let species: string[] = [];
  let nodeTypes: string[] = [];
  try {
    [species, nodeTypes] = await Promise.all([
      getAvailableSpecies(),
      getAvailableNodeTypes(),
    ]);
  } catch (err) {
    console.error("Error fetching filter options:", err);
  }
  return (
    <RepurposePage availableSpecies={species} availableNodeTypes={nodeTypes} />
  );
}
