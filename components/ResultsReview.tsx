"use client";
import { useState } from "react";
import Navbar from "@/components/NavBar";
import { ResultRow } from "@/lib/types";

interface CombinationData {
  id: number;
  co2: number;
  values: { [key: string]: string | number };
  numbers: { [key: string]: number }; // energyKWh, hdi and co2 as numbers, for sorting and the chart
  isLowest?: boolean;
}

// The three number columns. The table can be sorted by any of them.
const NUMBER_COLUMNS = [
  { key: "co2", label: "CO2", decimals: 0 },
  { key: "energyKWh", label: "Energy kWh", decimals: 0 },
  { key: "hdi", label: "HDI", decimals: 1 },
];

// Five evenly spaced labels from the smallest to the largest value.
const buildTicks = (min: number, max: number, decimals: number) => {
  const format = (value: number) =>
    value.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  if (min === max) return [format(min)];
  return [0, 1, 2, 3, 4].map((step) => format(min + ((max - min) * step) / 4));
};

// The chart columns, left to right. The bubbles on each column come from the results.
const COLUMNS = [
  { key: "ceiling", label: "Ceiling" },
  { key: "shgc", label: "SHGC" },
  { key: "uValue", label: "U_Value" },
  { key: "airTight", label: "Airtight" },
  { key: "walls", label: "Walls" },
  { key: "dwhr", label: "DWHR" },
  { key: "heating", label: "Heating" },
  { key: "vent", label: "Vent" },
  { key: "hotWater", label: "Hot Water" },
  { key: "energyKWh", label: "Energy kWH" },
  { key: "hdi", label: "HDI" },
  { key: "co2", label: "CO2" },
];

const CHART_WIDTH = 1200;
const CHART_HEIGHT = 280;
const PADDING_X = 60;
const USABLE_WIDTH = CHART_WIDTH - PADDING_X * 2;
const TOP_Y = 35;
const BOTTOM_Y = 245;
const USABLE_HEIGHT = BOTTOM_Y - TOP_Y;

const getAxisX = (index: number) => {
  return PADDING_X + index * (USABLE_WIDTH / (COLUMNS.length - 1));
};

// The Java server sends longer option names than the option cards use.
// These are the same short names as in data/options.ts, so the names match and fit in the chart.
const SHORT_NAMES: { [label: string]: string } = {
  "No DWHR": "None",
  "DWHR 30%": "30%",
  "DWHR 55%": "55%",
  "Condensing furnace": "Gas furnace",
  "No heat recovery": "None",
  "Vent fans (SRE 0)": "Vent fans",
  "HRV (SRE 70)": "HRV",
  "Gas instantaneous": "Gas inst.",
  "Electric heat pump": "Heat pump",
  "Electric tankless": "Tankless",
};
const shortName = (label: string) => SHORT_NAMES[label] ?? label;

interface ResultsViewProps {
  results: ResultRow[];
}

// The results page. app/results/[id]/page.tsx gets the results from the Java server and hands them in as a prop.
const ResultsView = ({ results }: ResultsViewProps) => {
  const [sortBy, setSortBy] = useState("co2");

  // Turn each result from the Java server into the shape this page uses.
  const rows: CombinationData[] = results
    .filter((row) => !row.error)
    .map((row, index) => ({
      id: index + 1,
      co2: Math.round(row.co2Kg),
      isLowest: row.bestCarbon,
      values: {
        ceiling: row.ceiling,
        shgc: row.shgc,
        uValue: row.uvalue,
        airTight: row.airtightness,
        walls: row.wall,
        dwhr: shortName(row.dwhr),
        heating: shortName(row.heating),
        vent: shortName(row.ventilation),
        hotWater: shortName(row.dhw),
        energyKWh: Math.round(row.energyKwh).toLocaleString("en-US"),
        hdi: String(row.hdi),
      },
      numbers: { co2: row.co2Kg, energyKWh: row.energyKwh, hdi: row.hdi },
    }));

  // Lowest first, by the column picked in "Sort by".
  const sortedRows = [...rows].sort(
    (a, b) => a.numbers[sortBy] - b.numbers[sortBy],
  );
  const lowest = rows.find((row) => row.isLowest) || sortedRows[0];
  const [selectedId, setSelectedId] = useState<number>(lowest ? lowest.id : 1);

  // For each column, the bubbles to show.
  // Option columns: each value in the results once. Number columns: five labels from lowest (top) to highest (bottom).
  const parameters = COLUMNS.map((column) => {
    const numberColumn = NUMBER_COLUMNS.find((n) => n.key === column.key);
    if (numberColumn) {
      const values = rows.map((row) => row.numbers[column.key]);
      const min = Math.min(...values);
      const max = Math.max(...values);
      return {
        ...column,
        isNumber: true,
        min,
        max,
        options: buildTicks(min, max, numberColumn.decimals),
      };
    }
    const all = rows.map((row) => String(row.values[column.key]));
    const options = all.filter((value, index) => all.indexOf(value) === index);
    return { ...column, isNumber: false, min: 0, max: 0, options };
  });

  // Where a combination crosses a column. Number columns: by value, the lowest at the top.
  const getY = (axisKey: string, combo: CombinationData) => {
    const axis = parameters.find((a) => a.key === axisKey);
    if (!axis) return CHART_HEIGHT / 2;
    if (axis.isNumber) {
      if (axis.max === axis.min) return CHART_HEIGHT / 2;
      return (
        TOP_Y +
        ((combo.numbers[axisKey] - axis.min) / (axis.max - axis.min)) *
          USABLE_HEIGHT
      );
    }
    const index = axis.options.indexOf(String(combo.values[axisKey]));
    if (index === -1 || axis.options.length === 1) return CHART_HEIGHT / 2;
    return TOP_Y + (index / (axis.options.length - 1)) * USABLE_HEIGHT;
  };

  const handleExportCSV = () => {
    const headers = parameters.map((a) => a.label).join(",");
    const csvRows = sortedRows.map((r) =>
      parameters
        .map((a) => `"${a.key === "co2" ? r.co2 : r.values[a.key]}"`)
        .join(","),
    );
    const csvContent =
      "data:text/csv;charset=utf-8," + [headers, ...csvRows].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "simulation_results.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (rows.length === 0) {
    return (
      <div className="min-h-screen bg-white font-sans text-slate-800 pb-16">
        <Navbar />
        <p className="max-w-6xl mx-auto px-4 pt-6 font-semibold">
          EnergyPlus did not give any results:{" "}
          {results[0]?.error ?? "nothing came back"}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 pb-16">
      <Navbar />

      <main
        className="mx-auto px-4 pt-6 space-y-6"
        style={{ maxWidth: "1340px" }}
      >
        <h1 className="text-4xl font-bold tracking-wider text-[#4A463C]">
          Results
        </h1>

        <div className="relative w-full bg-[#1C7C7D] border-2 border-[#2B2A33] rounded-[21px] p-6 text-white shadow-[0px_6px_4px_rgba(0,0,0,0.25)] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-bold tracking-wider uppercase text-teal-100">
              {rows.length === 1
                ? "Your design"
                : "Lowest emission of all " + rows.length}
            </div>
            <div className="text-4xl font-extrabold">
              {lowest.co2.toLocaleString("en-US")}{" "}
              <span className="text-xl font-normal">kg CO2 per year</span>
            </div>
            <div className="text-base text-teal-100 font-medium">
              {lowest.values.energyKWh} kWh per year
            </div>
          </div>
          <div className="max-w-2xl text-sm leading-relaxed text-teal-50">
            {COLUMNS.slice(0, 9)
              .map((column) => column.label + ": " + lowest.values[column.key])
              .join(", ")}
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <button
            onClick={handleExportCSV}
            className="px-4 py-2 text-sm font-bold tracking-wider text-white bg-[#C8553D] border-2 border-black rounded-md hover:bg-[#b04833] transition-colors"
          >
            Export CSV
          </button>
          <button
            onClick={() => setSelectedId(lowest.id)}
            className="px-4 py-2 text-sm font-bold tracking-wider text-[#4A463C] bg-white border-2 border-black rounded-md hover:bg-slate-100 transition-colors"
          >
            Clear all selections
          </button>
        </div>

        <div className="relative w-full bg-white border-2 border-[#2B2A33] rounded-[21px] shadow-[0px_6px_4px_rgba(0,0,0,0.25)] p-6 overflow-x-auto">
          <div
            className="grid grid-cols-12 text-center text-sm font-bold text-black border-b border-slate-200 pb-3 mb-2"
            style={{ minWidth: "950px" }}
          >
            {parameters.map((axis, idx) => (
              <div key={idx}>{axis.label}</div>
            ))}
          </div>

          <div
            className="relative"
            style={{ minWidth: "950px", height: `${CHART_HEIGHT}px` }}
          >
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              preserveAspectRatio="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              {parameters.map((_, i) => {
                const x = getAxisX(i);
                return (
                  <line
                    key={i}
                    x1={x}
                    y1={TOP_Y}
                    x2={x}
                    y2={BOTTOM_Y}
                    stroke="#000000"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    opacity="0.4"
                  />
                );
              })}

              {rows
                .filter((c) => c.id !== selectedId)
                .map((combo) => {
                  const points = parameters
                    .map((axis, i) => {
                      return `${getAxisX(i)},${getY(axis.key, combo)}`;
                    })
                    .join(" ");

                  return (
                    <polyline
                      key={combo.id}
                      fill="none"
                      stroke="#2B2A33"
                      strokeWidth="1.5"
                      opacity="0.3"
                      points={points}
                    />
                  );
                })}

              {(() => {
                const selectedCombo =
                  rows.find((c) => c.id === selectedId) || rows[0];
                const points = parameters
                  .map((axis, i) => {
                    return `${getAxisX(i)},${getY(axis.key, selectedCombo)}`;
                  })
                  .join(" ");

                return (
                  <polyline
                    fill="none"
                    stroke="#C8553D"
                    strokeWidth="3"
                    points={points}
                  />
                );
              })()}
            </svg>

            <div className="absolute inset-0 pointer-events-none">
              {parameters.map((axis, i) => {
                const x = getAxisX(i);
                const activeCombo =
                  rows.find((c) => c.id === selectedId) || rows[0];
                const activeVal = String(
                  axis.key === "co2"
                    ? activeCombo.co2
                    : activeCombo.values[axis.key],
                );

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
                    {axis.options.map((opt, index) => {
                      const isHighlighted = !axis.isNumber && opt === activeVal;
                      // On a number column, hide a scale label that the red bubble would cover.
                      const labelY =
                        TOP_Y +
                        (index / Math.max(1, axis.options.length - 1)) *
                          USABLE_HEIGHT;
                      const isCovered =
                        axis.isNumber &&
                        axis.options.length > 1 &&
                        Math.abs(labelY - getY(axis.key, activeCombo)) < 16;
                      return (
                        <span
                          key={opt}
                          className={`px-2 py-0.5 rounded-full text-xs border border-[#2B2A33] shadow-xs whitespace-nowrap transition-all ${
                            isHighlighted
                              ? "bg-[#C8553D]/80 font-bold text-black scale-105 z-10"
                              : "bg-white text-black"
                          } ${isCovered ? "invisible" : ""}`}
                        >
                          {opt}
                        </span>
                      );
                    })}
                    {axis.isNumber && axis.options.length > 1 && (
                      <span
                        className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded-full text-xs border border-[#2B2A33] whitespace-nowrap bg-[#C8553D] font-bold text-black z-10"
                        style={{ top: `${getY(axis.key, activeCombo)}px` }}
                      >
                        {axis.key === "co2"
                          ? activeCombo.co2.toLocaleString("en-US")
                          : activeCombo.values[axis.key]}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="bg-white border-2 border-black rounded-[21px] p-6 shadow-sm overflow-x-auto">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <h2 className="text-lg font-bold text-[#6A6355] tracking-wider uppercase">
              Combinations{" "}
              <span className="text-base text-slate-400 font-normal">
                ({rows.length} of {rows.length})
              </span>
            </h2>
            <div className="flex items-center gap-2 text-base">
              <span className="font-bold text-slate-500">Sort by:</span>
              {NUMBER_COLUMNS.map((column) => (
                <button
                  key={column.key}
                  type="button"
                  onClick={() => setSortBy(column.key)}
                  className={`px-2.5 py-1 rounded-md border font-bold cursor-pointer ${
                    sortBy === column.key
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {column.label}
                </button>
              ))}
            </div>
          </div>

          <table
            className="w-full text-left text-base text-[#4A463C] border-collapse"
            style={{ minWidth: "950px" }}
          >
            <thead>
              <tr className="border-b border-slate-200 font-bold text-slate-700">
                {parameters.map((axis) => (
                  <th key={axis.key} className="py-2 px-2">
                    {axis.label}
                  </th>
                ))}
                <th className="py-2 px-2 text-right">Tag</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setSelectedId(row.id)}
                  className={`border-b border-slate-100 hover:bg-slate-50 cursor-pointer transition-colors ${
                    row.id === selectedId ? "bg-[#C8553D]/20 font-semibold" : ""
                  }`}
                >
                  {parameters.map((axis) => (
                    <td key={axis.key} className="py-3 px-2">
                      {axis.key === "co2"
                        ? row.co2.toLocaleString("en-US")
                        : row.values[axis.key]}
                    </td>
                  ))}
                  <td className="py-2.5 px-2 text-right">
                    {row.isLowest && rows.length > 1 && (
                      <span className="px-3 py-1 text-sm uppercase font-bold text-white bg-[#C8553D] rounded-full">
                        LOWEST
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
};

export default ResultsView;
