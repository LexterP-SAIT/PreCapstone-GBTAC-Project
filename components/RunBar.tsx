"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { GROUPS, MAX_COMBINATIONS, MAX_RUNS } from "@/data/options";
import { runEnergyPlus } from "@/lib/api";

interface RunBarProps {
  studyName: string;
  selections: number[][]; // for each group, the positions of the ticked options
}

// The bar at the bottom. Run sends the ticked options to the Java server, which runs EnergyPlus.
const RunBar = ({ studyName, selections }: RunBarProps) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter(); // lets our code open another page, without a click on a Link

  // Every ticked option is combined with every other one.
  // Only the parts that change the building (env: true) need their own EnergyPlus run.
  let combinations = 1;
  let runs = 1;
  GROUPS.forEach((group, index) => {
    combinations = combinations * selections[index].length;
    if (group.env) {
      runs = runs * selections[index].length;
    }
  });

  const missing = GROUPS.filter(
    (_, index) => selections[index].length === 0,
  ).map((group) => group.tab);
  let problem = "";
  if (missing.length > 0) {
    problem = "Pick at least one option in: " + missing.join(", ");
  } else if (combinations > MAX_COMBINATIONS) {
    problem = "Over the limit of " + MAX_COMBINATIONS.toLocaleString();
    (" combinations. Remove some options.");
  } else if (runs > MAX_RUNS) {
    problem =
      "Over the limit of " +
      MAX_RUNS +
      " EnergyPlus runs. Remove some ceiling, window, airtightness or wall options.";
  }
  const ready = problem === "";

  const handleRun = async () => {
    setLoading(true);
    setError("");
    try {
      const id = await runEnergyPlus(studyName, selections); // waits until EnergyPlus is done (lib/api.ts)
      router.push("/results/" + id); // then opens the results page by itself
    } catch (problem) {
      setError("Could not run EnergyPlus. Is the Java server running?");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="sticky bottom-0 z-10 mt-9">
      <div
        className="flex flex-wrap items-center gap-x-7 gap-y-2.5 bg-white border-2 border-slate-900
          rounded-2xl px-5 py-3.5 shadow-[0_4px_0] shadow-slate-900"
      >
        <div>
          <div className="text-4xl font-extrabold leading-none">
            {combinations.toLocaleString()}
          </div>
          <div className="text-sm font-semibold text-slate-500">
            combinations
          </div>
        </div>
        <div>
          <div className="text-4xl font-extrabold leading-none">{runs}</div>
          <div className="text-sm font-semibold text-slate-500">
            EnergyPlus runs
          </div>
        </div>

        {!ready && (
          <p className="text-sm font-semibold text-slate-600">{problem}</p>
        )}
        {error.length > 0 && (
          <p className="text-sm font-semibold text-red-700">{error}</p>
        )}

        <button
          onClick={handleRun}
          disabled={!ready || loading}
          className="ml-auto min-h-12 px-6 rounded-xl bg-red-700 text-white font-extrabold text-base
            grid place-items-center cursor-pointer hover:bg-red-800 transition-colors
            disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? "Running EnergyPlus…" : "Run EnergyPlus"}
        </button>
      </div>
    </div>
  );
};

export default RunBar;
