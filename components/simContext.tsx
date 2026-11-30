"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Selections } from "@/data/options";
import { defaultSelections } from "@/lib/counts";
import {
  CsvParseStats,
  ParsedSimulationRow,
  filterRowsBySelections,
  getAvailableOptionValues,
  parseHtapCsvFile,
} from "@/lib/htapCSV";

const STORAGE_KEY = "gbtac_simulation_state_v1";

interface PersistedState {
  studyName: string;
  selections: Selections;
  stats: CsvParseStats | null;
  filteredRows: ParsedSimulationRow[];
}

interface SimulationContextValue {
  studyName: string;
  setStudyName: (name: string) => void;
  selections: Selections;
  setSelections: React.Dispatch<React.SetStateAction<Selections>>;
  allRows: ParsedSimulationRow[];
  filteredRows: ParsedSimulationRow[];
  availableOptions: Record<string, Set<string>> | null;
  stats: CsvParseStats | null;
  isParsing: boolean;
  parseProgress: number;
  parseError: string | null;
  uploadCsvFile: (file: File) => Promise<void>;
  clearDataset: () => void;
}

const SimulationContext = createContext<SimulationContextValue | null>(null);

export function SimulationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [studyName, setStudyName] = useState("Calgary insulation study");
  const [selections, setSelections] = useState<Selections>(() =>
    defaultSelections(),
  );
  const [allRows, setAllRows] = useState<ParsedSimulationRow[]>([]);
  const [restoredFilteredRows, setRestoredFilteredRows] = useState<
    ParsedSimulationRow[]
  >([]);
  const [stats, setStats] = useState<CsvParseStats | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);

  // Hydrate selections & filtered rows if the user reloads /results
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed.studyName) setStudyName(parsed.studyName);
      if (parsed.selections) setSelections(parsed.selections);
      if (parsed.stats) setStats(parsed.stats);
      if (Array.isArray(parsed.filteredRows)) {
        setRestoredFilteredRows(parsed.filteredRows);
      }
    } catch {
      // Ignore corrupt/unavailable sessionStorage
    }
  }, []);

const filteredRows = useMemo(() => {
  return allRows.length > 0 ? allRows : restoredFilteredRows;
}, [allRows, restoredFilteredRows]);

  const availableOptions = useMemo(() => {
    const source = allRows.length > 0 ? allRows : restoredFilteredRows;
    return source.length > 0 ? getAvailableOptionValues(source) : null;
  }, [allRows, restoredFilteredRows]);

  // Persist compact filtered results (capped safely for sessionStorage)
  useEffect(() => {
    try {
      const payload: PersistedState = {
        studyName,
        selections,
        stats,
        filteredRows: filteredRows.slice(0, 5000),
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // If dataset exceeds sessionStorage quota, keep working from in-memory state
    }
  }, [studyName, selections, stats, filteredRows]);

  const uploadCsvFile = useCallback(async (file: File) => {
    setIsParsing(true);
    setParseProgress(0);
    setParseError(null);
    try {
      const result = await parseHtapCsvFile(file, setParseProgress);
      setAllRows(result.rows);
      setRestoredFilteredRows([]);
      setStats(result.stats);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "Failed to parse CSV file.",
      );
    } finally {
      setIsParsing(false);
    }
  }, []);

  const clearDataset = useCallback(() => {
    setAllRows([]);
    setRestoredFilteredRows([]);
    setStats(null);
    setParseProgress(0);
    setParseError(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  return (
    <SimulationContext.Provider
      value={{
        studyName,
        setStudyName,
        selections,
        setSelections,
        allRows,
        filteredRows,
        availableOptions,
        stats,
        isParsing,
        parseProgress,
        parseError,
        uploadCsvFile,
        clearDataset,
      }}
    >
      {children}
    </SimulationContext.Provider>
  );
}

export function useSimulation() {
  const ctx = useContext(SimulationContext);
  if (!ctx) {
    throw new Error("useSimulation must be used inside <SimulationProvider>");
  }
  return ctx;
}
