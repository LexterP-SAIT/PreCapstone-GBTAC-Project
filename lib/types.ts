// One combination that comes back from the Java server. Only the parts we use are described.
export interface ResultRow {
  ceiling: string;
  shgc: string;
  uvalue: string;
  airtightness: string;
  wall: string;
  dwhr: string;
  heating: string;
  ventilation: string;
  dhw: string;
  energyKwh: number;
  hdi: number;
  co2Kg: number;
  bestCarbon: boolean;
  bestEnergy: boolean;
  error?: string; // only there if EnergyPlus failed for this one
}

// What GET /api/batch?id=... answers.
export interface Batch {
  batchId: string;
  name: string;
  results: ResultRow[];
}

// What POST /api/simulate answers.
export interface SimulateResponse {
  batchId: string;
}
