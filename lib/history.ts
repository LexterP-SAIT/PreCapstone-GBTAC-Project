export interface BatchSummary {
  batchId: string;
  name: string;
  createdAt: string;
  status: string;
}

const API = "http://localhost:8080/api";

// Fetches all saved simulation batches from the Java server (GET /api/batches).
export const getProjectHistory = async (): Promise<BatchSummary[]> => {
  const response = await fetch(API + "/batches", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("The server answered " + response.status);
  }
  const data: BatchSummary[] = await response.json();
  return Array.isArray(data) ? data : [];
};

// Download URL for a batch's saved CSV export (GET /api/export).
export const getBatchCsvExportUrl = (batchId: string): string => {
  return `${API}/export?id=${encodeURIComponent(batchId)}&format=csv`;
};
