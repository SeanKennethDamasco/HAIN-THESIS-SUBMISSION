import React, { useEffect, useState } from "react";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";

interface SystemData {
  api: { status: string };
  database: { status: string; responseTime: number | null };
  activeErrors: number;
  lastBackup: string | null;
}

const SystemStatus: React.FC = () => {
  const { token } = useAuth();
  const [system, setSystem] = useState<SystemData | null>(null);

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
      }
    };
    fetchSystem();
  }, [token]);

  return (
    <div className="bg-white rounded-xl p-8 border border-slate-200 shadow-sm flex flex-col h-full">
      <div className="flex justify-between items-center mb-8">
        <h3 className="text-lg font-bold text-primary">System Status</h3>
        <span className="flex items-center gap-1.5 px-3 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">
          <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
          OPERATIONAL
        </span>
      </div>

      <div className="flex-1 flex flex-col justify-between">
        <div className="space-y-4 flex-1 flex flex-col justify-center">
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
              className={`material-icons ${system?.api.status === "online" ? "text-green-500" : "text-red-500"}`}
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
                  Database Response Time: {system?.database.responseTime ?? "—"}
                  ms
                </p>
              </div>
            </div>
            <span
              className={`material-icons ${system?.database.status === "online" ? "text-green-500" : "text-red-500"}`}
            >
              {system?.database.status === "online" ? "check_circle" : "cancel"}
            </span>
          </div>

          <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
            <div className="flex items-center gap-4">
              <span
                className={`material-icons ${(system?.activeErrors ?? 0 > 0) ? "text-red-500" : "text-green-500"}`}
              >
                {(system?.activeErrors ?? 0 > 0)
                  ? "error_outline"
                  : "check_circle"}
              </span>
              <div>
                <p className="text-sm font-bold text-primary">
                  Active Errors (Last 24h): {system?.activeErrors ?? 0}
                </p>
                <p className="text-xs text-slate-500">Critical Alerts: None</p>
              </div>
            </div>
            <span
              className={`material-icons ${(system?.activeErrors ?? 0 > 0) ? "text-orange-500" : "text-green-500"}`}
            >
              {(system?.activeErrors ?? 0 > 0) ? "warning" : "check_circle"}
            </span>
          </div>
        </div>

        <div className="mt-8 p-4 border border-dashed border-slate-200 rounded-lg text-center bg-slate-50">
          <p className="text-xs text-slate-500 font-medium">
            Last Backup: {system?.lastBackup ?? "N/A"}
          </p>
        </div>
      </div>
    </div>
  );
};

export default SystemStatus;
