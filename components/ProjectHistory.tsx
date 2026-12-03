"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BatchSummary,
  getBatchCsvExportUrl,
  getProjectHistory,
} from "@/lib/history";

const ProjectHistory = () => {
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [query, setQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  useEffect(() => {
    let cancelled = false;

    getProjectHistory()
      .then((data) => {
        if (!cancelled) {
          setBatches(data);
          setError("");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            "Could not load project history. Make sure the Java server (bsim/Server.java) is running on http://localhost:8080.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const handleRefresh = () => {
    setLoading(true);
    setError("");
    setRefreshKey((prev) => prev + 1);
  };

  const visibleBatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? batches.filter(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            b.batchId.toLowerCase().includes(q) ||
            b.createdAt.toLowerCase().includes(q),
        )
      : batches;

    return [...filtered].sort((a, b) =>
      sortOrder === "newest"
        ? b.batchId.localeCompare(a.batchId)
        : a.batchId.localeCompare(b.batchId),
    );
  }, [batches, query, sortOrder]);

  return (
    <main
      className="mx-auto px-4 pt-6 space-y-6"
      style={{ maxWidth: "1340px" }}
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold tracking-wider text-[#4A463C]">
            Project History
          </h1>
          <p className="text-sm font-semibold text-slate-500 mt-1">
            Saved EnergyPlus simulation batches from the local server
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="px-4 py-2 text-sm font-bold tracking-wider text-[#4A463C] bg-white border-2 border-black rounded-md hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <Link
            href="/#inputs"
            className="px-4 py-2 text-sm font-bold tracking-wider text-white bg-[#C8553D] border-2 border-black rounded-md hover:bg-[#b04833] transition-colors"
          >
            + New Simulation
          </Link>
        </div>
      </div>

      <div className="relative w-full bg-[#1C7C7D] border-2 border-[#2B2A33] rounded-[21px] p-6 text-white shadow-[0px_6px_4px_rgba(0,0,0,0.25)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-sm font-bold tracking-wider uppercase text-teal-100">
            Saved Projects
          </div>
          <div className="text-4xl font-extrabold">
            {batches.length}{" "}
            <span className="text-xl font-normal">
              {batches.length === 1 ? "run" : "runs"} recorded
            </span>
          </div>
        </div>
        <div className="max-w-xl text-sm leading-relaxed text-teal-50">
          {batches[0]
            ? `Most recent project: ${batches[0].name} (${batches[0].createdAt || batches[0].batchId}). Select any run below to reopen its chart and combinations table.`
            : "Run an EnergyPlus simulation from the options page to save and review past projects here."}
        </div>
      </div>

      {error && (
        <div className="rounded-[21px] border-2 border-red-700 bg-red-50 p-6 flex flex-wrap items-center justify-between gap-4">
          <p className="text-base font-bold text-red-800">{error}</p>
          <button
            type="button"
            onClick={handleRefresh}
            className="px-4 py-2 text-sm font-bold text-white bg-red-700 border-2 border-black rounded-md hover:bg-red-800 transition-colors cursor-pointer"
          >
            Try again
          </button>
        </div>
      )}

      {loading && batches.length === 0 && !error && (
        <div className="bg-white border-2 border-black rounded-[21px] p-10 text-center text-base font-semibold text-slate-500">
          Loading saved projects...
        </div>
      )}

      {!loading && !error && batches.length === 0 && (
        <div className="bg-slate-50 border-2 border-[#2B2A33] rounded-[21px] p-10 text-center space-y-4">
          <h2 className="text-xl font-extrabold text-slate-900">
            No saved projects yet
          </h2>
          <p className="text-base text-slate-600 max-w-xl mx-auto">
            Once you run EnergyPlus from the design options page, each completed
            project batch will appear here so you can reopen its results or
            download its CSV anytime.
          </p>
          <div className="pt-2">
            <Link
              href="/#inputs"
              className="inline-block px-5 py-2.5 text-base font-bold text-white bg-[#1C7C7D] border-2 border-black rounded-lg hover:bg-[#166364] transition-colors"
            >
              Choose Design Options
            </Link>
          </div>
        </div>
      )}

      {batches.length > 0 && (
        <div className="bg-white border-2 border-black rounded-[21px] p-6 shadow-sm overflow-x-auto">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <h2 className="text-lg font-bold text-[#6A6355] tracking-wider uppercase">
              Saved Runs{" "}
              <span className="text-base text-slate-400 font-normal">
                ({visibleBatches.length} of {batches.length})
              </span>
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by name, date, or ID..."
                aria-label="Filter saved projects"
                className="min-w-60 px-3 py-1.5 text-sm font-medium text-slate-800 bg-white border-2 border-slate-300 rounded-md focus:border-slate-900 focus:outline-none"
              />
              <div className="flex items-center gap-1.5 text-sm">
                <span className="font-bold text-slate-500">Order:</span>
                <button
                  type="button"
                  onClick={() => setSortOrder("newest")}
                  className={`px-2.5 py-1 rounded-md border font-bold cursor-pointer ${
                    sortOrder === "newest"
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  Newest
                </button>
                <button
                  type="button"
                  onClick={() => setSortOrder("oldest")}
                  className={`px-2.5 py-1 rounded-md border font-bold cursor-pointer ${
                    sortOrder === "oldest"
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  Oldest
                </button>
              </div>
            </div>
          </div>

          {visibleBatches.length === 0 ? (
            <p className="py-8 text-center text-base font-medium text-slate-500">
              No projects match &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <table
              className="w-full text-left text-base text-[#4A463C] border-collapse"
              style={{ minWidth: "760px" }}
            >
              <thead>
                <tr className="border-b border-slate-200 font-bold text-slate-700">
                  <th className="py-2.5 px-3">Project Name</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3">Batch ID</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleBatches.map((batch) => (
                  <tr
                    key={batch.batchId}
                    className="border-b border-slate-100 hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-3.5 px-3 font-bold text-slate-900">
                      <Link
                        href={`/results/${batch.batchId}`}
                        className="hover:text-[#1C7C7D] hover:underline underline-offset-2"
                      >
                        {batch.name}
                      </Link>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      {batch.createdAt || "—"}
                    </td>
                    <td className="py-3.5 px-3 font-mono text-sm text-slate-500">
                      {batch.batchId}
                    </td>
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/results/${batch.batchId}`}
                          className="px-3.5 py-1.5 text-sm font-bold text-white bg-[#1C7C7D] border-2 border-black rounded-md hover:bg-[#166364] transition-colors"
                        >
                          View Results
                        </Link>
                        <a
                          href={getBatchCsvExportUrl(batch.batchId)}
                          className="px-2.5 py-1.5 text-sm font-bold text-[#4A463C] bg-white border-2 border-black rounded-md hover:bg-slate-100 transition-colors"
                        >
                          CSV
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </main>
  );
};

export default ProjectHistory;
