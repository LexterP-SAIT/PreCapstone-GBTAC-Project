"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import Navbar from "@/components/NavBar";
import { GROUPS } from "@/data/options";
import { GroupKey, ParsedSimulationRow } from "@/lib/htapCSV";
import { useSimulation } from "@/components/simContext";

interface AxisConfig {
  key: string;
  label: string;
  isNumeric: boolean;
  options: string[];
  min?: number;
  max?: number;
}

const CHART_WIDTH = 1200;
const CHART_HEIGHT = 280;
const PADDING_X = 60;
const USABLE_WIDTH = CHART_WIDTH - PADDING_X * 2;
const TOP_Y = 35;
const BOTTOM_Y = 245;
const USABLE_HEIGHT = BOTTOM_Y - TOP_Y;
const MAX_BACKGROUND_LINES = 400;
const ROWS_PER_PAGE = 50;

const DESIGN_AXES: { key: GroupKey; label: string }[] = [
  { key: "ceiling", label: "Ceiling" },
  { key: "shgc", label: "SHGC" },
  { key: "u", label: "U-Value" },
  { key: "air", label: "Airtight" },
  { key: "wall", label: "Walls" },
  { key: "dwhr", label: "DWHR" },
  { key: "heat", label: "Heating" },
  { key: "vent", label: "Vent" },
  { key: "dhw", label: "Hot Water" },
];

const METRIC_AXES = [
  { key: "energyKwh", label: "Energy kWh" },
  { key: "hdi", label: "HDI" },
  { key: "co2Kg", label: "CO2 (kg)" },
] as const;

const FORMAT_LABELS: Record<string, string> = {
  raw: "HTAP Raw CSV",
  cleaned: "HTAP Cleaned CSV",
  external: "External Simulation CSV",
};

function buildNumericTicks(min: number, max: number, decimals = 0): string[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return ["0"];
  if (min === max) {
    return [min.toLocaleString("en-US", { maximumFractionDigits: decimals })];
  }
  const steps = 4;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const val = min + ((max - min) * i) / steps;
    return val.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  });
}

function getRowAxisValue(
  row: ParsedSimulationRow,
  key: string,
): string | number {
  if (key === "energyKwh") return row.energyKwh;
  if (key === "hdi") return row.hdi;
  if (key === "co2Kg") return row.co2Kg;
  return row.values[key as GroupKey] ?? "";
}

function formatRowDescription(row: ParsedSimulationRow): string {
  const fullName = (groupKey: GroupKey) => {
    const g = GROUPS.find((grp) => grp.key === groupKey);
    const shortVal = row.values[groupKey];
    return g?.options.find((o) => o.short === shortVal)?.name ?? shortVal;
  };
  return [
    fullName("heat"),
    fullName("vent"),
    `DWHR: ${fullName("dwhr")}`,
    `Hot water: ${fullName("dhw")}`,
    `${fullName("ceiling")} ceiling`,
    `${fullName("wall")} walls`,
    `ACH50 ${fullName("air")}`,
    `Window U-${fullName("u")} / SHGC ${fullName("shgc")}`,
  ].join(" · ");
}

export default function CsvResultsPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const {
    filteredRows,
    stats,
    isParsing,
    parseProgress,
    parseError,
    uploadCsvFile,
  } = useSimulation();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [pillFilters, setPillFilters] = useState<
    Partial<Record<GroupKey, string>>
  >({});
  const [sortBy, setSortBy] = useState<"co2Kg" | "energyKwh" | "hdi">("co2Kg");
  const [page, setPage] = useState(1);

  const visibleRows = useMemo(() => {
    const activeEntries = Object.entries(pillFilters).filter(([, v]) =>
      Boolean(v),
    ) as [GroupKey, string][];

    const filtered =
      activeEntries.length === 0
        ? filteredRows
        : filteredRows.filter((row) =>
            activeEntries.every(([k, val]) => row.values[k] === val),
          );

    return [...filtered].sort((a, b) => a[sortBy] - b[sortBy]);
  }, [filteredRows, pillFilters, sortBy]);

  const lowestRow = useMemo(() => {
    if (visibleRows.length === 0) return null;
    return visibleRows.reduce(
      (best, r) => (r.co2Kg < best.co2Kg ? r : best),
      visibleRows[0],
    );
  }, [visibleRows]);

  const activeRow = useMemo(() => {
    if (visibleRows.length === 0) return null;
    return (
      visibleRows.find((r) => r.id === selectedId) ??
      lowestRow ??
      visibleRows[0]
    );
  }, [visibleRows, selectedId, lowestRow]);

  const axes: AxisConfig[] = useMemo(() => {
    const designAxes: AxisConfig[] = DESIGN_AXES.map(({ key, label }) => {
      const group = GROUPS.find((g) => g.key === key);
      const present = new Set(filteredRows.map((r) => r.values[key]));
      const orderedOptions = (group?.options.map((o) => o.short) ?? []).filter(
        (opt) => present.has(opt),
      );
      return {
        key,
        label,
        isNumeric: false,
        options: orderedOptions.length > 0 ? orderedOptions : ["—"],
      };
    });

    const getMinMax = (vals: number[]) =>
      vals.length > 0
        ? { min: Math.min(...vals), max: Math.max(...vals) }
        : { min: 0, max: 0 };

    const eRange = getMinMax(filteredRows.map((r) => r.energyKwh));
    const hRange = getMinMax(filteredRows.map((r) => r.hdi));
    const cRange = getMinMax(filteredRows.map((r) => r.co2Kg));

    const metricAxes: AxisConfig[] = [
      {
        key: "energyKwh",
        label: "Energy kWh",
        isNumeric: true,
        min: eRange.min,
        max: eRange.max,
        options: buildNumericTicks(eRange.min, eRange.max, 0),
      },
      {
        key: "hdi",
        label: "HDI",
        isNumeric: true,
        min: hRange.min,
        max: hRange.max,
        options: buildNumericTicks(hRange.min, hRange.max, 1),
      },
      {
        key: "co2Kg",
        label: "CO2 (kg)",
        isNumeric: true,
        min: cRange.min,
        max: cRange.max,
        options: buildNumericTicks(cRange.min, cRange.max, 0),
      },
    ];

    return [...designAxes, ...metricAxes];
  }, [filteredRows]);

  const getAxisX = (index: number) =>
    PADDING_X + index * (USABLE_WIDTH / Math.max(1, axes.length - 1));

  const getAxisY = (axis: AxisConfig, val: string | number) => {
    if (axis.isNumeric) {
      const num = Number(val);
      const min = axis.min ?? 0;
      const max = axis.max ?? 0;
      if (max === min) return CHART_HEIGHT / 2;
      const ratio = (num - min) / (max - min);
      return TOP_Y + Math.max(0, Math.min(1, ratio)) * USABLE_HEIGHT;
    }
    const idx = axis.options.indexOf(String(val));
    if (idx === -1 || axis.options.length <= 1) return CHART_HEIGHT / 2;
    return TOP_Y + (idx / (axis.options.length - 1)) * USABLE_HEIGHT;
  };

  const backgroundRows = useMemo(() => {
    const others = visibleRows.filter((r) => r.id !== activeRow?.id);
    if (others.length <= MAX_BACKGROUND_LINES) return others;
    const step = Math.ceil(others.length / MAX_BACKGROUND_LINES);
    return others.filter((_, idx) => idx % step === 0);
  }, [visibleRows, activeRow]);

  const totalPages = Math.max(1, Math.ceil(visibleRows.length / ROWS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = visibleRows.slice(
    (safePage - 1) * ROWS_PER_PAGE,
    safePage * ROWS_PER_PAGE,
  );

  const handleTogglePillFilter = (key: GroupKey, opt: string) => {
    setPage(1);
    setPillFilters((prev) => {
      if (prev[key] === opt) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: opt };
    });
  };

  const handleClearFilters = () => {
    setPillFilters({});
    setSelectedId(lowestRow?.id ?? null);
    setPage(1);
  };

  const handleExportCSV = () => {
    if (visibleRows.length === 0) return;
    const headers = [...axes.map((a) => a.label), "RunNumber"].join(",");
    const lines = visibleRows.map((r) =>
      [
        ...axes.map((a) => `"${getRowAxisValue(r, a.key)}"`),
        `"${r.runNumber}"`,
      ].join(","),
    );
    const blob = new Blob([[headers, ...lines].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "csv_simulation_results.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPillFilters({});
    setSelectedId(null);
    setPage(1);
    await uploadCsvFile(file);
    e.target.value = "";
  };

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 pb-16">
      <Navbar />

      <main
        className="mx-auto px-4 pt-6 space-y-6"
        style={{ maxWidth: "1340px" }}
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-wider text-[#4A463C]">
              CSV Simulation Results
            </h1>
            <p className="text-sm font-semibold text-slate-500 mt-0.5">
              {stats
                ? `${stats.fileName} · ${FORMAT_LABELS[stats.format] ?? stats.format} · ${stats.inScopeRows.toLocaleString()} in-scope rows`
                : "Upload an HTAP or external simulation CSV to inspect in-scope results"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={isParsing}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-sm font-bold tracking-wider text-white bg-[#1C7C7D] border-2 border-black rounded-md hover:bg-[#166364] transition-colors cursor-pointer disabled:opacity-50"
            >
              {isParsing
                ? `Parsing (${parseProgress}%)...`
                : stats
                  ? "Upload New CSV"
                  : "Upload CSV"}
            </button>
            <button
              type="button"
              disabled={visibleRows.length === 0}
              onClick={handleExportCSV}
              className="px-4 py-2 text-sm font-bold tracking-wider text-white bg-[#C8553D] border-2 border-black rounded-md hover:bg-[#b04833] transition-colors cursor-pointer disabled:opacity-40"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleClearFilters}
              className="px-4 py-2 text-sm font-bold tracking-wider text-[#4A463C] bg-white border-2 border-black rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Clear chart filters
            </button>
          </div>
        </div>

        {isParsing && (
          <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden border-2 border-black">
            <div
              className="h-full bg-[#1C7C7D] transition-all duration-150"
              style={{ width: `${parseProgress}%` }}
            />
          </div>
        )}

        {parseError && (
          <div className="p-4 rounded-xl border-2 border-red-700 bg-red-50 text-base font-bold text-red-800">
            {parseError}
          </div>
        )}

        {filteredRows.length === 0 && !isParsing ? (
          <div className="rounded-[21px] border-2 border-[#2B2A33] bg-slate-50 p-10 text-center space-y-4">
            <h2 className="text-xl font-extrabold text-slate-900">
              {stats
                ? "No in-scope rows found in this CSV"
                : "No CSV uploaded yet"}
            </h2>
            <p className="text-base text-slate-600 max-w-xl mx-auto">
              Upload a raw HTAP output CSV, cleaned HTAP CSV, or external
              simulation CSV whose parameter values fall within the
              project&apos;s 9 design option groups.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-5 py-2.5 text-base font-bold text-white bg-[#1C7C7D] border-2 border-black rounded-lg hover:bg-[#166364] cursor-pointer"
              >
                Upload CSV
              </button>
              <Link
                href="/#inputs"
                className="px-5 py-2.5 text-base font-bold text-slate-900 bg-white border-2 border-black rounded-lg hover:bg-slate-100"
              >
                ← Back to options
              </Link>
            </div>
          </div>
        ) : (
          <>
            {lowestRow && (
              <div className="relative w-full bg-[#1C7C7D] border-2 border-[#2B2A33] rounded-[21px] p-6 text-white shadow-[0px_6px_4px_rgba(0,0,0,0.25)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-base font-bold tracking-wider uppercase text-teal-100">
                    LOWEST EMISSION OF {visibleRows.length.toLocaleString()}{" "}
                    IN-SCOPE COMBINATIONS
                  </div>
                  <div className="text-3xl font-extrabold">
                    {lowestRow.co2Kg.toLocaleString("en-US")}{" "}
                    <span className="text-lg font-normal">kg CO₂ per year</span>
                  </div>
                  <div className="text-base text-teal-100 font-medium">
                    {lowestRow.energyKwh.toLocaleString("en-US")} kWh/yr · HDI{" "}
                    {lowestRow.hdi} kWh/m²
                    {lowestRow.utilBillNet !== null
                      ? ` · Est. $${lowestRow.utilBillNet.toLocaleString("en-US")}/yr`
                      : ""}
                  </div>
                </div>
                <div className="max-w-2xl test-base leading-relaxed text-teal-50">
                  {formatRowDescription(lowestRow)}
                </div>
              </div>
            )}

            <div className="relative w-full bg-white border-2 border-[#2B2A33] rounded-[21px] shadow-[0px_6px_4px_rgba(0,0,0,0.25)] p-6 overflow-x-auto">
              <div
                className="grid grid-cols-12 text-center text-sm font-bold text-black border-b border-slate-200 pb-3 mb-2"
                style={{ minWidth: "980px" }}
              >
                {axes.map((axis) => (
                  <div key={axis.key}>{axis.label}</div>
                ))}
              </div>

              <div
                className="relative"
                style={{ minWidth: "980px", height: `${CHART_HEIGHT}px` }}
              >
                <svg
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                  preserveAspectRatio="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  {axes.map((axis, i) => {
                    const x = getAxisX(i);
                    return (
                      <line
                        key={axis.key}
                        x1={x}
                        y1={TOP_Y}
                        x2={x}
                        y2={BOTTOM_Y}
                        stroke="#000000"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                        opacity="0.35"
                      />
                    );
                  })}

                  {backgroundRows.map((combo) => {
                    const points = axes
                      .map((axis, i) => {
                        const x = getAxisX(i);
                        const y = getAxisY(
                          axis,
                          getRowAxisValue(combo, axis.key),
                        );
                        return `${x},${y}`;
                      })
                      .join(" ");

                    return (
                      <polyline
                        key={combo.id}
                        fill="none"
                        stroke="#2B2A33"
                        strokeWidth="1.2"
                        opacity={visibleRows.length > 80 ? "0.12" : "0.28"}
                        points={points}
                      />
                    );
                  })}

                  {activeRow && (
                    <polyline
                      fill="none"
                      stroke="#C8553D"
                      strokeWidth="3"
                      points={axes
                        .map((axis, i) => {
                          const x = getAxisX(i);
                          const y = getAxisY(
                            axis,
                            getRowAxisValue(activeRow, axis.key),
                          );
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  )}
                </svg>

                <div className="absolute inset-0 pointer-events-none">
                  {axes.map((axis, i) => {
                    const x = getAxisX(i);
                    const activeVal = activeRow
                      ? String(getRowAxisValue(activeRow, axis.key))
                      : "";

                    return (
                      <div
                        key={axis.key}
                        className={`absolute top-0 bottom-0 flex flex-col items-center -translate-x-1/2 ${
                          axis.options.length === 1
                            ? "justify-center"
                            : "justify-between"
                        }`}
                        style={{
                          left: `${(x / CHART_WIDTH) * 100}%`,
                          paddingTop: `${TOP_Y - 12}px`,
                          paddingBottom: `${CHART_HEIGHT - BOTTOM_Y - 12}px`,
                        }}
                      >
                        {axis.options.map((opt) => {
                          const isDesignAxis = !axis.isNumeric;
                          const isFiltered =
                            isDesignAxis &&
                            pillFilters[axis.key as GroupKey] === opt;
                          const isHighlighted =
                            isDesignAxis && opt === activeVal;

                          if (!isDesignAxis) {
                            return (
                              <span
                                key={opt}
                                className="px-2 py-0.5 rounded-full text-xs border border-slate-900 bg-white text-black whitespace-nowrap"
                              >
                                {opt}
                              </span>
                            );
                          }

                          return (
                            <button
                              type="button"
                              key={opt}
                              onClick={() =>
                                handleTogglePillFilter(
                                  axis.key as GroupKey,
                                  opt,
                                )
                              }
                              title={`Filter by ${axis.label}: ${opt}`}
                              className={`pointer-events-auto cursor-pointer px-2 py-0.5 rounded-full text-sm border shadow-xs whitespace-nowrap transition-all ${
                                isFiltered
                                  ? "bg-[#1C7C7D] text-white border-black font-bold scale-105 z-20"
                                  : isHighlighted
                                    ? "bg-[#C8553D]/85 font-bold text-black border-[#2B2A33] scale-105 z-10"
                                    : "bg-white text-black border-[#2B2A33] hover:bg-slate-100"
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="text-sm text-slate-500 mt-3">
                Tip: Click any design option pill above to filter the chart and
                table, or click a table row to highlight its curve in red.
              </p>
            </div>

            <div className="bg-white border-2 border-black rounded-[21px] p-6 shadow-sm overflow-x-auto">
              <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
                <h2 className="text-lg font-bold text-[#6A6355] tracking-wider uppercase">
                  Combinations{" "}
                  <span className="text-base text-slate-400 font-normal">
                    ({visibleRows.length.toLocaleString()} of{" "}
                    {filteredRows.length.toLocaleString()})
                  </span>
                </h2>

                <div className="flex items-center gap-2 text-base">
                  <span className="font-bold text-slate-500">Sort by:</span>
                  {METRIC_AXES.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => {
                        setSortBy(m.key);
                        setPage(1);
                      }}
                      className={`px-2.5 py-1 rounded-md border font-bold cursor-pointer ${
                        sortBy === m.key
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <table
                className="w-full text-left text-base text-[#4A463C] border-collapse"
                style={{ minWidth: "980px" }}
              >
                <thead>
                  <tr className="border-b border-slate-200 font-bold text-slate-700">
                    {axes.map((axis) => (
                      <th key={axis.key} className="py-2 px-2">
                        {axis.label}
                      </th>
                    ))}
                    <th className="py-2 px-2 text-right">Tag</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.map((row) => {
                    const isLowest = lowestRow?.id === row.id;
                    const isSelected = activeRow?.id === row.id;
                    return (
                      <tr
                        key={row.id}
                        onClick={() => setSelectedId(row.id)}
                        className={`border-b border-slate-100 hover:bg-slate-50 cursor-pointer transition-colors ${
                          isSelected ? "bg-[#C8553D]/20 font-semibold" : ""
                        }`}
                      >
                        {axes.map((axis) => {
                          const rawVal = getRowAxisValue(row, axis.key);
                          const display =
                            typeof rawVal === "number"
                              ? rawVal.toLocaleString("en-US")
                              : rawVal;
                          return (
                            <td key={axis.key} className="py-2.5 px-2">
                              {display}
                            </td>
                          );
                        })}
                        <td className="py-3 px-2 text-right">
                          {isLowest && (
                            <span className="px-3 py-1 text-sm uppercase font-bold text-white bg-[#C8553D] rounded-full">
                              LOWEST
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-4 text-sm font-bold text-slate-600">
                  <span>
                    Page {safePage} of {totalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded border border-slate-900 bg-white disabled:opacity-40 cursor-pointer"
                    >
                      ← Prev
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      className="px-3 py-1 rounded border border-slate-900 bg-white disabled:opacity-40 cursor-pointer"
                    >
                      Next →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
