import { useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";

interface ScanResult {
  flagged: number;
  message?: string;
}

export default function ScannerPanel({ onScanComplete }: { onScanComplete?: () => void }) {
  const { token } = useAuth();
  const [scanning, setScanning] = useState<"posts" | "usernames" | null>(null);
  const [results, setResults] = useState<{ posts?: ScanResult; usernames?: ScanResult }>({});

  const runScan = async (type: "posts" | "usernames") => {
    setScanning(type);
    try {
      const res = await axios.post(
        `${import.meta.env.VITE_API_URL}/api/moderation/scan/${type}`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setResults((prev) => ({ ...prev, [type]: res.data }));
      onScanComplete?.();
    } catch {
      setResults((prev) => ({ ...prev, [type]: { flagged: -1 } }));
    } finally {
      setScanning(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        Scan existing content against the banned words list. Matches are added to the Flagged Queue for review.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <ScanCard
          icon="article"
          title="Posts & Comments"
          description="Scan all post titles, descriptions, and comments."
          loading={scanning === "posts"}
          result={results.posts}
          onScan={() => runScan("posts")}
        />
        <ScanCard
          icon="person"
          title="Usernames"
          description="Scan all display names and usernames."
          loading={scanning === "usernames"}
          result={results.usernames}
          onScan={() => runScan("usernames")}
        />
      </div>
    </div>
  );
}

function ScanCard({
  icon, title, description, loading, result, onScan,
}: {
  icon: string;
  title: string;
  description: string;
  loading: boolean;
  result?: { flagged: number; message?: string };
  onScan: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <span className="material-icons text-primary text-xl">{icon}</span>
        </div>
        <div>
          <p className="text-sm font-bold text-slate-800">{title}</p>
          <p className="mt-0.5 text-xs text-slate-500">{description}</p>
        </div>
      </div>

      {result && (
        <div className={`rounded-lg px-4 py-3 text-sm font-medium ${
          result.flagged === -1
            ? "bg-red-50 text-red-700"
            : result.flagged === 0
              ? "bg-green-50 text-green-700"
              : "bg-amber-50 text-amber-700"
        }`}>
          {result.flagged === -1
            ? "Scan failed. Try again."
            : result.flagged === 0
              ? result.message ?? "No violations found."
              : `${result.flagged} item${result.flagged > 1 ? "s" : ""} flagged for review.`}
        </div>
      )}

      <button
        onClick={onScan}
        disabled={loading}
        className="mt-auto flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-60"
      >
        {loading ? (
          <>
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
              <path className="opacity-80" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Scanning...
          </>
        ) : (
          <>
            <span className="material-icons text-base">search</span>
            Run Scan
          </>
        )}
      </button>
    </div>
  );
}
