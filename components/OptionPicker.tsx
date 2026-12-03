"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { GROUPS } from "@/data/options";
import { useSimulation } from "@/components/simContext";
import GroupTabs from "@/components/GroupTabs";
import OptionCard from "@/components/OptionCard";
import SelectionSummary from "@/components/SelectionSummary";
import RunBar from "@/components/RunBar";

const OptionPicker = () => {
  const [currentGroup, setCurrentGroup] = useState(0);
  const [studyName, setStudyName] = useState("Calgary insulation study");
  const [selections, setSelections] = useState(
    GROUPS.map(() => [] as number[]),
  );
  const group = GROUPS[currentGroup];
  const ticked = selections[currentGroup];
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The uploaded HTAP CSV (Lexter's simContext).
  const {
    allRows,
    stats: csvStats,
    isParsing,
    parseProgress,
    parseError,
    uploadCsvFile,
    clearDataset,
  } = useSimulation();

  //handles ticking options, select all, clear, next and back buttons
  const handleToggle = (position: number) => {
    setSelections((prev) =>
      prev.map((selected, index) =>
        index === currentGroup
          ? selected.includes(position)
            ? selected.filter((p) => p !== position)
            : [...selected, position].sort((a, b) => a - b)
          : selected,
      ),
    );
  };

  const handleSelectAll = () => {
    setSelections((prev) =>
      prev.map((selected, index) =>
        index === currentGroup ? group.options.map((_, i) => i) : selected,
      ),
    );
  };

  const handleClearAll = () => {
    setSelections((prev) =>
      prev.map((selected, index) => (index === currentGroup ? [] : selected)),
    );
  };

  const handleNext = () => {
    if (currentGroup < GROUPS.length - 1) {
      setCurrentGroup((prev) => prev + 1);
    }
  };

  const handleBack = () => {
    if (currentGroup > 0) {
      setCurrentGroup((prev) => prev - 1);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadCsvFile(file);
    e.target.value = "";
  };

  return (
    <main id="inputs" className="bg-white pt-14">
      <div className="max-w-6xl mx-auto px-4 pb-32">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-2.5">
          <div>
            <p className="text-sm font-extrabold tracking-widest uppercase text-red-700">
              Step 1 of 2 · Design options
            </p>
            <h2 className="text-[clamp(28px,4.4vw,44px)] leading-tight font-extrabold text-slate-900 mt-1.5 text-balance">
              What should we build?
            </h2>
          </div>
          <Link
            href="/history"
            className="min-h-10 px-4 rounded-xl border-2 border-slate-900 bg-teal-100 text-teal-900 text-sm font-bold
              grid place-items-center hover:bg-teal-200 transition-colors"
          >
            Project History
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 mb-5">
          <label
            htmlFor="study"
            className="text-sm font-bold tracking-wide uppercase text-slate-500"
          >
            Study name
          </label>
          <input
            id="study"
            value={studyName}
            onChange={(e) => setStudyName(e.target.value)}
            placeholder="Name this study"
            maxLength={80}
            className="flex-1 min-w-64 max-w-md min-h-11 px-3.5 rounded-lg border-2 border-slate-900 bg-white font-semibold"
          />
        </div>

        <section className="mb-6 rounded-2xl border-2 border-slate-900 bg-slate-50 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold uppercase tracking-wider text-slate-900">
                Upload HTAP CSV
              </h3>
              <p className="text-sm text-slate-600 mt-0.5">
                Accepts <code>.csv</code> files only (raw or cleaned HTAP
                output). Out-of-scope rows are filtered automatically.
              </p>
            </div>
            <div className="flex items-center gap-2">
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
                className="min-h-10 px-4 rounded-xl border-2 border-slate-900 bg-[#1C7C7D] text-white text-base font-bold
                  cursor-pointer hover:bg-[#166364] disabled:opacity-50 transition-colors"
              >
                {isParsing
                  ? `Parsing CSV (${parseProgress}%)...`
                  : csvStats
                    ? "Replace CSV"
                    : "Upload CSV"}
              </button>
              {csvStats && !isParsing && (
                <>
                  <Link
                    href="/results/csv"
                    className="min-h-10 px-4 rounded-xl border-2 border-slate-900 bg-red-700 text-white text-base font-bold
    grid place-items-center hover:bg-red-800 transition-colors"
                  >
                    View Results ({allRows.length.toLocaleString()})
                  </Link>
                  <button
                    type="button"
                    onClick={clearDataset}
                    className="min-h-10 px-3 rounded-xl border-2 border-slate-900 bg-white text-slate-800 text-sm font-bold
                      cursor-pointer hover:bg-slate-100 transition-colors"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          {isParsing && (
            <div className="mt-3 w-full h-2.5 bg-slate-200 rounded-full overflow-hidden border border-slate-900">
              <div
                className="h-full bg-[#1C7C7D] transition-all duration-150"
                style={{ width: `${parseProgress}%` }}
              />
            </div>
          )}

          {parseError && (
            <p className="mt-3 text-sm font-bold text-red-700">{parseError}</p>
          )}

          {csvStats && !isParsing && (
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-slate-700">
              <span>
                File: <b className="text-slate-900">{csvStats.fileName}</b> (
                {csvStats.format} format)
              </span>
              <span>
                Scanned:{" "}
                <b className="text-slate-900">
                  {csvStats.totalRowsScanned.toLocaleString()}
                </b>
              </span>
              <span>
                In-scope rows:{" "}
                <b className="text-[#1C7C7D]">
                  {csvStats.inScopeRows.toLocaleString()}
                </b>
              </span>
              <span>
                Excluded out-of-scope/foundation:{" "}
                <b className="text-slate-900">
                  {(
                    csvStats.skippedOutOfScope +
                    csvStats.skippedDuplicateOrFoundation
                  ).toLocaleString()}
                </b>
              </span>
            </div>
          )}
        </section>

        <GroupTabs
          currentGroup={currentGroup}
          setCurrentGroup={setCurrentGroup}
        />

        <section className="bg-white rounded-2xl border-2 border-slate-900 p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 mb-4">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="text-sm font-extrabold text-red-700">
                Part 1 Options:
              </span>
              <h3 className="text-xl font-extrabold text-slate-900">
                {group.title}
              </h3>
              <span className="text-sm text-slate-500">{group.q}</span>
            </div>
            <div className="flex items-baseline gap-3.5 text-sm font-bold">
              <span>
                {ticked.length} of {group.options.length} selected.
              </span>
              <button
                type="button"
                className="text-red-700 underline underline-offset-2 cursor-pointer"
                onClick={handleSelectAll}
              >
                select all
              </button>
              <button
                type="button"
                className="text-red-700 underline underline-offset-2 cursor-pointer"
                onClick={handleClearAll}
              >
                clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
            {group.options.map((option, position) => (
              <OptionCard
                key={option.name}
                name={option.name}
                desc={option.desc}
                selected={ticked.includes(position)}
                onClick={() => handleToggle(position)}
              />
            ))}
          </div>

          <div className="flex justify-between gap-2.5 mt-5">
            <button
              type="button"
              onClick={handleBack}
              disabled={currentGroup === 0}
              className="min-h-10 px-4 rounded-full border-2 border-slate-900 bg-white font-bold text-sm grid place-items-center cursor-pointer"
            >
              ← Back
            </button>
            <button
              type="button"
              onClick={handleNext}
              disabled={currentGroup === GROUPS.length - 1}
              className="min-h-10 px-4 rounded-full border-2 border-slate-900 bg-white font-bold text-sm grid place-items-center cursor-pointer"
            >
              Next →
            </button>
          </div>
        </section>

        <SelectionSummary selections={selections} currentGroup={currentGroup} />

        <RunBar studyName={studyName} selections={selections} />
      </div>
    </main>
  );
};

export default OptionPicker;
