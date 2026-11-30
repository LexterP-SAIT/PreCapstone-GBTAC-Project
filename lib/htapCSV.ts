import { GROUPS, Selections } from "@/data/options";

export type GroupKey =
  | "ceiling"
  | "shgc"
  | "u"
  | "dwhr"
  | "heat"
  | "vent"
  | "air"
  | "wall"
  | "dhw";

export type CsvFormat = "raw" | "cleaned" | "external";

export interface ParsedSimulationRow {
  id: number;
  runNumber: number;
  values: Record<GroupKey, string>;
  energyKwh: number;
  energyGj: number;
  elecKwh: number;
  gasM3: number;
  hdi: number;
  meui: number;
  co2Kg: number;
  utilBillNet: number | null;
}

export interface CsvParseStats {
  fileName: string;
  format: CsvFormat;
  totalRowsScanned: number;
  inScopeRows: number;
  skippedFailedOrBlank: number;
  skippedOutOfScope: number;
  skippedDuplicateOrFoundation: number;
}

export interface CsvParseResult {
  rows: ParsedSimulationRow[];
  stats: CsvParseStats;
}

export const DEFAULT_GRID_EF_KG_PER_KWH = 0.47;
export const DEFAULT_GAS_EF_KG_PER_M3 = 1.92;
export const GJ_TO_KWH = 277.7778;

const ALLOWED_SHORTS: Record<GroupKey, Set<string>> = GROUPS.reduce(
  (acc, group) => {
    acc[group.key as GroupKey] = new Set(group.options.map((o) => o.short));
    return acc;
  },
  {} as Record<GroupKey, Set<string>>,
);

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function normHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function findAlias(normHeaders: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const pos = normHeaders.indexOf(alias);
    if (pos !== -1) return pos;
  }
  return -1;
}

function isEmptyVal(v: string | undefined): boolean {
  if (!v) return true;
  const upper = v.trim().toUpperCase();
  return upper === "" || upper === "NA" || upper === "N/A" || upper === "NONE";
}

function toNum(v: string | undefined): number {
  if (!v) return 0;
  const cleaned = v.replace(/,/g, "").trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeCeiling(raw: string): string | null {
  const m = raw.match(/(\d+)/);
  if (!m) return null;
  const val = `R-${m[1]}`;
  return ALLOWED_SHORTS.ceiling.has(val) ? val : null;
}

function normalizeWall(raw: string): string | null {
  const m = raw.match(/R-?(\d+)/i) ?? raw.match(/^(\d+)$/);
  if (!m) return null;
  const val = `R-${m[1]}`;
  return ALLOWED_SHORTS.wall.has(val) ? val : null;
}

function normalizeAir(raw: string): string | null {
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const val = num.toFixed(1);
  return ALLOWED_SHORTS.air.has(val) ? val : null;
}

function normalizeUValue(raw: string): string | null {
  const m = raw.match(/u(\d+(?:\.\d+)?)/i) ?? raw.match(/^(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const val = num.toFixed(2);
  return ALLOWED_SHORTS.u.has(val) ? val : null;
}

function normalizeShgc(values: string[]): string | null {
  const nums = values
    .map((v) => Number(v.replace(/,/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return null;
  const avg = nums.reduce((sum, n) => sum + n, 0) / nums.length;
  const val = avg.toFixed(3);
  return ALLOWED_SHORTS.shgc.has(val) ? val : null;
}

function normalizeDwhr(raw: string): string | null {
  if (isEmptyVal(raw)) return ALLOWED_SHORTS.dwhr.has("None") ? "None" : null;
  const m = raw.match(/(\d+)/);
  if (!m) return null;
  const val = `${m[1]}%`;
  return ALLOWED_SHORTS.dwhr.has(val) ? val : null;
}

function normalizeHeating(raw: string): string | null {
  const lower = raw.toLowerCase();
  let val: string | null = null;
  if (lower.includes("gshp") || lower.includes("ground")) val = "GSHP";
  else if (lower.includes("ashp") || lower.includes("air")) val = "ASHP";
  else if (
    lower.includes("furnace") ||
    lower.includes("gas") ||
    isEmptyVal(raw)
  ) {
    val = "Gas furnace";
  }
  return val && ALLOWED_SHORTS.heat.has(val) ? val : null;
}

function normalizeVent(raw: string): string | null {
  const lower = raw.toLowerCase();
  if (isEmptyVal(raw) || lower.includes("no vent")) {
    return ALLOWED_SHORTS.vent.has("None") ? "None" : null;
  }
  let val: string | null = null;
  if (lower.includes("hrv")) val = "HRV";
  else if (lower.includes("ventfan") || lower.includes("fan"))
    val = "Vent fans";
  return val && ALLOWED_SHORTS.vent.has(val) ? val : null;
}

function normalizeDhw(raw: string | undefined): string | null {
  if (!raw || isEmptyVal(raw) || raw === "BaseDHW") {
    return ALLOWED_SHORTS.dhw.has("Gas tank") ? "Gas tank" : null;
  }
  const lower = raw.toLowerCase();
  let val: string | null = null;
  if (lower.includes("gasinstant") || lower.includes("inst")) val = "Gas inst.";
  else if (lower.includes("heatpump") || lower.includes("heat pump"))
    val = "Heat pump";
  else if (lower.includes("tankless")) val = "Tankless";
  else if (lower.includes("basedhw") || lower.includes("tank"))
    val = "Gas tank";
  return val && ALLOWED_SHORTS.dhw.has(val) ? val : null;
}

export async function parseHtapCsvFile(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<CsvParseResult> {
  const reader = file.stream().getReader();
  const decoder = new TextDecoder("utf-8");

  let leftover = "";
  let bytesRead = 0;
  let headers: string[] | null = null;
  let format: CsvFormat = "raw";

  const idx = {
    success: -1,
    runNumber: -1,
    ceiling: -1,
    windows: -1,
    shgcCols: [] as number[],
    dwhr: -1,
    heat: -1,
    vent: -1,
    air: -1,
    wall: -1,
    dhw: -1,
    foundationSlab: -1,
    foundationWall: -1,
    energyGj: -1,
    energyKwh: -1,
    elecKwh: -1,
    gasM3: -1,
    tedi: -1,
    meui: -1,
    co2Kg: -1,
    utilBillNet: -1,
  };

  const rows: ParsedSimulationRow[] = [];
  const seenCombos = new Set<string>();
  const stats: CsvParseStats = {
    fileName: file.name,
    format: "raw",
    totalRowsScanned: 0,
    inScopeRows: 0,
    skippedFailedOrBlank: 0,
    skippedOutOfScope: 0,
    skippedDuplicateOrFoundation: 0,
  };

  const initHeaders = (headerFields: string[]) => {
    headers = headerFields.map((h) => h.replace(/^\uFEFF/, "").trim());
    const exact = (name: string) => headers!.indexOf(name);
    const normHeaders = headers.map(normHeader);

    const isRawHtap =
      exact("input|Opt-Ceilings") !== -1 ||
      exact("output|Energy-Total-GJ") !== -1;
    const isCleanedHtap =
      exact("Ceilings") !== -1 && exact("Energy-Total-GJ") !== -1;

    if (isRawHtap) {
      format = "raw";
      stats.format = "raw";
      idx.success = exact("status|success");
      idx.runNumber = exact("configuration|RunNumber");
      idx.ceiling = exact("input|Opt-Ceilings");
      idx.windows = exact("input|Opt-Windows");
      idx.shgcCols = headers
        .map((h, i) => (h.startsWith("archetype|Win-SHGC-") ? i : -1))
        .filter((i) => i !== -1);
      idx.dwhr = exact("input|Opt-DWHR");
      idx.heat = exact("input|Opt-Heating-Cooling");
      idx.vent = exact("input|Opt-VentSystem");
      idx.air =
        exact("input|Opt-ACH") !== -1
          ? exact("input|Opt-ACH")
          : exact("archetype|Archetype-ACH");
      idx.wall = exact("input|Opt-AboveGradeWall");
      idx.dhw = exact("input|Opt-DHWSystem");
      idx.foundationSlab = exact("input|Opt-FoundationSlabOnGrade");
      idx.foundationWall = exact("input|Opt-FoundationWallExtIns");
      idx.energyGj = exact("output|Energy-Total-GJ");
      idx.elecKwh = exact("output|EnergyEleckWh");
      idx.gasM3 = exact("output|EnergyGasM3");
      idx.tedi = exact("output|TEDI_kWh_m2");
      idx.meui = exact("output|MEUI_kWh_m2");
      idx.utilBillNet = exact("output|Util-Bill-Net");
      return;
    }

    if (isCleanedHtap) {
      format = "cleaned";
      stats.format = "cleaned";
      idx.runNumber = exact("RunNumber");
      idx.ceiling = exact("Ceilings");
      idx.windows = exact("Windows");
      const shgcCol = exact("SHGC");
      idx.shgcCols = shgcCol !== -1 ? [shgcCol] : [];
      idx.dwhr = exact("DWHR");
      idx.heat = exact("Heating-Cooling");
      idx.vent = exact("VentSystem");
      idx.air = exact("ACH");
      idx.wall = exact("AboveGradeWall");
      idx.dhw = exact("DHWSystem");
      idx.energyGj = exact("Energy-Total-GJ");
      return;
    }

    // External simulation tool CSV (EnergyPlus, custom scripts, or exported CSVs)
    idx.runNumber = findAlias(normHeaders, [
      "runnumber",
      "run",
      "id",
      "simid",
      "combination",
    ]);
    idx.ceiling = findAlias(normHeaders, [
      "ceiling",
      "ceilings",
      "ceilinginsulation",
      "ceilingr",
    ]);
    idx.windows = findAlias(normHeaders, [
      "uvalue",
      "u",
      "windows",
      "windowu",
      "windowuvalue",
    ]);
    const extShgc = findAlias(normHeaders, [
      "shgc",
      "solargain",
      "winshgc",
      "windowshgc",
    ]);
    idx.shgcCols = extShgc !== -1 ? [extShgc] : [];
    idx.dwhr = findAlias(normHeaders, ["dwhr", "drainwaterheatrecovery"]);
    idx.heat = findAlias(normHeaders, [
      "heating",
      "heat",
      "heatingcooling",
      "hvac",
    ]);
    idx.vent = findAlias(normHeaders, ["vent", "ventilation", "ventsystem"]);
    idx.air = findAlias(normHeaders, [
      "airtight",
      "airtightness",
      "air",
      "ach",
      "ach50",
    ]);
    idx.wall = findAlias(normHeaders, [
      "walls",
      "wall",
      "abovegradewall",
      "wallinsulation",
    ]);
    idx.dhw = findAlias(normHeaders, [
      "hotwater",
      "dhw",
      "dhwsystem",
      "hotwatersystem",
    ]);

    idx.energyKwh = findAlias(normHeaders, [
      "energykwh",
      "totalkwh",
      "kwh",
      "energy",
    ]);
    idx.energyGj = findAlias(normHeaders, [
      "energytotalgj",
      "energygj",
      "totalgj",
    ]);
    idx.elecKwh = findAlias(normHeaders, [
      "energyeleckwh",
      "eleckwh",
      "electricitykwh",
    ]);
    idx.gasM3 = findAlias(normHeaders, [
      "energygasm3",
      "gasm3",
      "naturalgasm3",
    ]);
    idx.tedi = findAlias(normHeaders, [
      "hdi",
      "tedi",
      "tedikwhm2",
      "heatingdemandintensity",
    ]);
    idx.meui = findAlias(normHeaders, ["meui", "meuikwhm2", "eui"]);
    idx.co2Kg = findAlias(normHeaders, [
      "co2",
      "co2kg",
      "co2peryear",
      "emissions",
      "ghg",
      "ghgkg",
    ]);
    idx.utilBillNet = findAlias(normHeaders, [
      "utilbillnet",
      "utilitybill",
      "annualcost",
      "cost",
    ]);

    const hasDesignCols =
      idx.ceiling !== -1 &&
      idx.windows !== -1 &&
      idx.shgcCols.length > 0 &&
      idx.dwhr !== -1 &&
      idx.heat !== -1 &&
      idx.vent !== -1 &&
      idx.air !== -1 &&
      idx.wall !== -1;

    const hasMetricCol =
      idx.energyKwh !== -1 ||
      idx.energyGj !== -1 ||
      idx.co2Kg !== -1 ||
      idx.tedi !== -1;

    if (hasDesignCols && hasMetricCol) {
      format = "external";
      stats.format = "external";
      return;
    }

    throw new Error(
      "Unrecognized CSV columns. Upload an HTAP raw/cleaned CSV or an external simulation CSV containing the design option columns (Ceiling, SHGC, U-Value, Airtight, Walls, DWHR, Heating, Vent) and at least one metric (Energy kWh/GJ, HDI, or CO2).",
    );
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;

    const fields = parseCsvLine(line);
    if (!headers) {
      initHeaders(fields);
      return;
    }

    stats.totalRowsScanned++;

    if (format === "raw") {
      if (idx.success !== -1 && fields[idx.success]?.toLowerCase() !== "true") {
        stats.skippedFailedOrBlank++;
        return;
      }
      if (
        (idx.foundationSlab !== -1 &&
          !isEmptyVal(fields[idx.foundationSlab])) ||
        (idx.foundationWall !== -1 && !isEmptyVal(fields[idx.foundationWall]))
      ) {
        stats.skippedDuplicateOrFoundation++;
        return;
      }
    }

    const ceiling = normalizeCeiling(fields[idx.ceiling] ?? "");
    const u = normalizeUValue(fields[idx.windows] ?? "");
    const shgc = normalizeShgc(idx.shgcCols.map((c) => fields[c] ?? ""));
    const dwhr = normalizeDwhr(fields[idx.dwhr] ?? "");
    const heat = normalizeHeating(fields[idx.heat] ?? "");
    const vent = normalizeVent(fields[idx.vent] ?? "");
    const air = normalizeAir(fields[idx.air] ?? "");
    const wall = normalizeWall(fields[idx.wall] ?? "");
    const dhw = normalizeDhw(idx.dhw !== -1 ? fields[idx.dhw] : undefined);

    if (
      !ceiling ||
      !u ||
      !shgc ||
      !dwhr ||
      !heat ||
      !vent ||
      !air ||
      !wall ||
      !dhw
    ) {
      stats.skippedOutOfScope++;
      return;
    }

    const comboKey = `${ceiling}|${shgc}|${u}|${dwhr}|${heat}|${vent}|${air}|${wall}|${dhw}`;
    if (seenCombos.has(comboKey)) {
      stats.skippedDuplicateOrFoundation++;
      return;
    }
    seenCombos.add(comboKey);

    const energyKwh =
      idx.energyKwh !== -1
        ? Math.round(toNum(fields[idx.energyKwh]))
        : Math.round(toNum(fields[idx.energyGj]) * GJ_TO_KWH);

    const energyGj =
      idx.energyGj !== -1
        ? Number(toNum(fields[idx.energyGj]).toFixed(2))
        : Number((energyKwh / GJ_TO_KWH).toFixed(2));

    const elecKwh = idx.elecKwh !== -1 ? toNum(fields[idx.elecKwh]) : energyKwh;
    const gasM3 = idx.gasM3 !== -1 ? toNum(fields[idx.gasM3]) : 0;
    const hdi =
      idx.tedi !== -1 ? Number(toNum(fields[idx.tedi]).toFixed(1)) : 0;
    const meui =
      idx.meui !== -1 ? Number(toNum(fields[idx.meui]).toFixed(1)) : 0;

    let co2Kg: number;
    if (idx.co2Kg !== -1 && fields[idx.co2Kg] !== "") {
      co2Kg = Math.round(toNum(fields[idx.co2Kg]));
    } else if (idx.elecKwh !== -1 || idx.gasM3 !== -1) {
      co2Kg = Math.round(
        elecKwh * DEFAULT_GRID_EF_KG_PER_KWH + gasM3 * DEFAULT_GAS_EF_KG_PER_M3,
      );
    } else {
      co2Kg = Math.round(
        energyKwh *
          (heat === "Gas furnace" ? 0.185 : DEFAULT_GRID_EF_KG_PER_KWH),
      );
    }

    const utilBillNet =
      idx.utilBillNet !== -1 && fields[idx.utilBillNet] !== ""
        ? Number(toNum(fields[idx.utilBillNet]).toFixed(2))
        : null;

    rows.push({
      id: rows.length + 1,
      runNumber:
        idx.runNumber !== -1
          ? Math.round(toNum(fields[idx.runNumber]))
          : rows.length + 1,
      values: { ceiling, shgc, u, dwhr, heat, vent, air, wall, dhw },
      energyKwh,
      energyGj,
      elecKwh,
      gasM3,
      hdi,
      meui,
      co2Kg,
      utilBillNet,
    });
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    bytesRead += value.byteLength;
    const chunkText = leftover + decoder.decode(value, { stream: true });
    const lines = chunkText.split(/\r?\n/);
    leftover = lines.pop() ?? "";

    for (const line of lines) {
      processLine(line);
    }

    if (onProgress && file.size > 0) {
      onProgress(Math.min(99, Math.round((bytesRead / file.size) * 100)));
    }
  }

  leftover += decoder.decode();
  if (leftover.trim()) {
    processLine(leftover);
  }

  stats.inScopeRows = rows.length;
  onProgress?.(100);
  return { rows, stats };
}

export function filterRowsBySelections(
  rows: ParsedSimulationRow[],
  selections: Selections,
): ParsedSimulationRow[] {
  const allowedByGroup: Record<string, Set<string>> = {};

  for (const group of GROUPS) {
    const pickedIndices = selections[group.key] ?? [];
    allowedByGroup[group.key] = new Set(
      pickedIndices
        .map((pos) => group.options[pos]?.short)
        .filter((s): s is string => Boolean(s)),
    );
  }

  return rows.filter((row) =>
    GROUPS.every((group) =>
      allowedByGroup[group.key].has(row.values[group.key as GroupKey]),
    ),
  );
}

export function getAvailableOptionValues(
  rows: ParsedSimulationRow[],
): Record<string, Set<string>> {
  const map: Record<string, Set<string>> = {};
  for (const group of GROUPS) {
    map[group.key] = new Set<string>();
  }
  for (const row of rows) {
    for (const group of GROUPS) {
      map[group.key].add(row.values[group.key as GroupKey]);
    }
  }
  return map;
}
