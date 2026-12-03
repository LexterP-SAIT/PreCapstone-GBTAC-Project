import { GROUPS } from "@/data/options";
import { Batch, SimulateResponse } from "@/lib/types";

// The Java server (bsim/Server.java). It starts EnergyPlus.
const API = "http://localhost:8080/api";

// Sends the picked options to the Java server and waits until EnergyPlus is done.
// selections: for each group, the positions of the ticked options.
// Gives back the id of the run, which the results page needs.
export const runEnergyPlus = async (
  studyName: string,
  selections: number[][],
): Promise<string> => {
  // One entry per part: the Java name of the part, and the Java names of the ticked options.
  const choices = GROUPS.map((group, index) => ({
    part: group.server,
    options: selections[index].map((position) => group.options[position].key),
  }));

  const response = await fetch(API + "/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: studyName, choices }),
  });
  if (!response.ok) {
    throw new Error("The server answered " + response.status);
  }
  const data: SimulateResponse = await response.json();
  return data.batchId;
};

// Asks the Java server for the results of one run.
// Gives back null if there is no run with that id.
export const getResults = async (id: string): Promise<Batch | null> => {
  const path = "/batch?id=" + encodeURIComponent(id);
  for (const base of [API, "http://127.0.0.1:8080/api"]) {
    try {
      const response = await fetch(base + path, { cache: "no-store" });
      if (!response.ok) {
        return null;
      }
      const data: Batch = await response.json();
      return data;
    } catch {
      // Fall back to 127.0.0.1 if localhost fails (e.g. IPv6 ::1), or return null if server is offline.
    }
  }
  return null;
};
