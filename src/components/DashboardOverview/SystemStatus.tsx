import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { MotionPanel, SkeletonBlock } from "./DashboardMotion";

interface SystemData {
  api: { status: string };
  database: { status: string; responseTime: number | null };
  activeErrors: number;
  lastBackup: string | null;
}

const StatusSkeleton = () => (
  <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
    <div className="flex items-center gap-4">
      <SkeletonBlock className="h-7 w-7 rounded-full" />
      <div>
        <SkeletonBlock className="h-4 w-32" />
        <SkeletonBlock className="mt-2 h-3 w-44" />
      </div>
    </div>
    <SkeletonBlock className="h-6 w-6 rounded-full" />
  </div>
);

const SystemStatus: React.FC = () => {
  const { token } = useAuth();
  const [system, setSystem] = useState<SystemData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSystem = async () => {
      try {
        const res = await axios.get(
          `${import.meta.env.VITE_API_URL}/api/stats/system`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        setSystem(res.data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    if (token) fetchSystem();
  }, [token]);

  const hasErrors = (system?.activeErrors ?? 0) > 0;

  return (
    <MotionPanel
      delayMs={320}
      className="bg-white rounded-xl p-8 border border-slate-200 shadow-sm flex flex-col h-full"
    >
      <div className="flex justify-between items-center mb-8">
        <h3 className="text-lg font-bold text-primary">System Status</h3>
        <span className="flex items-center gap-1.5 px-3 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">
          <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
          {loading ? "CHECKING" : "OPERATIONAL"}
        </span>
      </div>

      <div className="flex-1 flex flex-col justify-between">
        <div className="space-y-4 flex-1 flex flex-col justify-start">
          {loading ? (
            <>
              <StatusSkeleton />
              <StatusSkeleton />
              <StatusSkeleton />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span className="material-icons text-secondary">cloud_queue</span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      API Status:{" "}
                      {system?.api.status === "online" ? "Online" : "Offline"}
                    </p>
                    <p className="text-xs text-slate-500">
                      Service Connectivity: Success
                    </p>
                  </div>
                </div>
                <span
                  className={`material-icons ${
                    system?.api.status === "online" ? "text-green-500" : "text-red-500"
                  }`}
                >
                  {system?.api.status === "online" ? "check_circle" : "cancel"}
                </span>
              </div>

              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span className="material-icons text-secondary">storage</span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      Database Cluster
                    </p>
                    <p className="text-xs text-slate-500">
                      Database Response Time: {system?.database.responseTime ?? "N/A"} ms
                    </p>
                  </div>
                </div>
                <span
                  className={`material-icons ${
                    system?.database.status === "online"
                      ? "text-green-500"
                      : "text-red-500"
                  }`}
                >
                  {system?.database.status === "online" ? "check_circle" : "cancel"}
                </span>
              </div>

              <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
                <div className="flex items-center gap-4">
                  <span
                    className={`material-icons ${
                      hasErrors ? "text-red-500" : "text-green-500"
                    }`}
                  >
                    {hasErrors ? "error_outline" : "check_circle"}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-primary">
                      Active Errors (Last 24h): {system?.activeErrors ?? 0}
                    </p>
                    <p className="text-xs text-slate-500">Critical Alerts: None</p>
                  </div>
                </div>
                <span
                  className={`material-icons ${
                    hasErrors ? "text-orange-500" : "text-green-500"
                  }`}
                >
                  {hasErrors ? "warning" : "check_circle"}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="mt-6 p-4 border border-dashed border-slate-200 rounded-lg text-center bg-slate-50">
          <p className="text-xs text-slate-500 font-medium">
            Last Backup: {loading ? "Checking..." : system?.lastBackup ?? "N/A"}
          </p>
        </div>
      </div>
    </MotionPanel>
  );
};

export default SystemStatus;
