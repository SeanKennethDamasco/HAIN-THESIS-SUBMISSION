import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import FlaggedQueuePanel from "./FlaggedQueuePanel";

interface ScanResult {
  flagged: number;
  message?: string;
}

type ToastState = {
  type: "success" | "warning" | "error";
  title: string;
  message: string;
} | null;

const SCAN_ENDPOINTS = [
  { key: "posts", label: "Posts and comments" },
  { key: "usernames", label: "Usernames" },
] as const;

const getResultMessage = (flagged: number, scannedLabels: string[]) => {
  if (flagged > 0) {
    return `${flagged} flagged item${flagged > 1 ? "s" : ""} found from ${scannedLabels.join(" and ")}.`;
  }

  return `No violations found from ${scannedLabels.join(" and ")}.`;
};

export default function ScannerPanel() {
  const { token } = useAuth();
  const [scanning, setScanning] = useState(false);
  const [results, setResults] = useState<Record<string, ScanResult>>({});
  const [toast, setToast] = useState<ToastState>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const totalFlagged = useMemo(
    () =>
      Object.values(results).reduce(
        (sum, result) => sum + Math.max(0, Number(result.flagged) || 0),
        0,
      ),
    [results],
  );

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const runScan = async () => {
    if (!token || scanning) return;

    setScanning(true);
    setToast(null);

    const nextResults: Record<string, ScanResult> = {};
    let failed = false;

    for (const endpoint of SCAN_ENDPOINTS) {
      try {
        const res = await axios.post(
          `${import.meta.env.VITE_API_URL}/api/moderation/scan/${endpoint.key}`,
          {},
          { headers: { Authorization: `Bearer ${token}` } },
        );
        nextResults[endpoint.key] = res.data;
      } catch {
        failed = true;
        nextResults[endpoint.key] = {
          flagged: -1,
          message: `${endpoint.label} scan failed.`,
        };
      }
    }

    const flagged = Object.values(nextResults).reduce(
      (sum, result) => sum + Math.max(0, Number(result.flagged) || 0),
      0,
    );
    const scannedLabels = SCAN_ENDPOINTS.map((endpoint) => endpoint.label);

    setResults(nextResults);
    setRefreshKey((key) => key + 1);
    setToast(
      failed
        ? {
            type: "error",
            title: "Scan incomplete",
            message: "Some content could not be scanned. Check the API connection and try again.",
          }
        : flagged > 0
          ? {
              type: "warning",
              title: "Flagged items found",
              message: getResultMessage(flagged, scannedLabels),
            }
          : {
              type: "success",
              title: "Scan completed",
              message: getResultMessage(flagged, scannedLabels),
            },
    );
    setScanning(false);
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`fixed right-6 top-20 z-50 w-[min(360px,calc(100vw-2rem))] rounded-lg border bg-white p-4 shadow-xl ${
            toast.type === "error"
              ? "border-red-200"
              : toast.type === "warning"
                ? "border-amber-200"
                : "border-emerald-200"
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                toast.type === "error"
                  ? "bg-red-50 text-red-600"
                  : toast.type === "warning"
                    ? "bg-amber-50 text-amber-600"
                    : "bg-emerald-50 text-emerald-600"
              }`}
            >
              <span className="material-icons text-lg">
                {toast.type === "error"
                  ? "error"
                  : toast.type === "warning"
                    ? "flag"
                    : "check_circle"}
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">{toast.title}</p>
              <p className="mt-0.5 text-sm leading-5 text-slate-500">
                {toast.message}
              </p>
            </div>
            <button
              onClick={() => setToast(null)}
              className="rounded-md px-2 py-1 text-xs font-semibold text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Dismiss scan notification"
            >
              Close
            </button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-800">Scanner</h2>
            <p className="mt-1 text-sm text-slate-500">
              Manually scan posts, comments, and usernames against the banned words list.
            </p>
            {Object.keys(results).length > 0 && (
              <p className="mt-2 text-xs font-semibold text-slate-400">
                Last scan: {totalFlagged} flagged item{totalFlagged === 1 ? "" : "s"}.
              </p>
            )}
          </div>

          <button
            onClick={runScan}
            disabled={scanning}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {scanning ? "Scanning..." : "Run Scan"}
          </button>
        </div>
      </div>

      <FlaggedQueuePanel refreshKey={refreshKey} />
    </div>
  );
}
