import React from "react";

const SystemStatus: React.FC = () => {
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
          {/* API Status */}
          <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
            <div className="flex items-center gap-4">
              <span className="material-icons text-secondary">cloud_queue</span>
              <div>
                <p className="text-sm font-bold text-primary">
                  API Status: Online
                </p>
                <p className="text-xs text-slate-500">
                  Service Connectivity: Success
                </p>
              </div>
            </div>
            <span className="material-icons text-green-500">check_circle</span>
          </div>

          {/* Database */}
          <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
            <div className="flex items-center gap-4">
              <span className="material-icons text-secondary">storage</span>
              <div>
                <p className="text-sm font-bold text-primary">
                  Database Cluster
                </p>
                <p className="text-xs text-slate-500">
                  Database Response Time: 32ms
                </p>
              </div>
            </div>
            <span className="material-icons text-green-500">check_circle</span>
          </div>

          {/* Active Errors */}
          <div className="flex items-center justify-between p-4 bg-background-light rounded-lg">
            <div className="flex items-center gap-4">
              <span className="material-icons text-red-500">error_outline</span>
              <div>
                <p className="text-sm font-bold text-primary">
                  Active Errors (Last 24h): 2
                </p>
                <p className="text-xs text-slate-500">Critical Alerts: None</p>
              </div>
            </div>
            <span className="material-icons text-orange-500">warning</span>
          </div>
        </div>

        {/* Last Backup */}
        <div className="mt-8 p-4 border border-dashed border-slate-200 rounded-lg text-center bg-slate-50">
          <p className="text-xs text-slate-500 font-medium">
            Last Backup: Feb 26, 2026
          </p>
        </div>
      </div>
    </div>
  );
};

export default SystemStatus;
