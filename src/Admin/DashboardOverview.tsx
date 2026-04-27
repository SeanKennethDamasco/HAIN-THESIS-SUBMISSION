import React, { useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import StatsCards, {
  type DashboardNavigationTarget,
} from "../components/DashboardOverview/StatsCard";
import UserTierChart from "../components/DashboardOverview/UserTierChart";
import SystemStatus from "../components/DashboardOverview/SystemStatus";
import ActiveUserTrend from "../components/DashboardOverview/ActiveUserTrend";
import Footer from "../components/Footer";
import { DashboardMotionStyles } from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";

interface DashboardExportRow {
  category: string;
  metric: string;
  value: string;
}

const DashboardOverview: React.FC<{
  onNavigate?: (target: DashboardNavigationTarget) => void;
}> = ({ onNavigate }) => {
  const { token } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleExportReport = async () => {
    if (!token || exporting) return;

    setExporting(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/stats/dashboard-export`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        throw new Error("Failed to export dashboard report");
      }

      const data = await res.json();
      const rows: DashboardExportRow[] = Array.isArray(data.rows) ? data.rows : [];

      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.setTextColor(29, 60, 47);
      doc.text("HAIN Admin - Dashboard Overview Report", 14, 20);

      doc.setFontSize(9);
      doc.setTextColor(107, 114, 128);
      doc.text(
        `Exported: ${new Date(data.exportedAt ?? Date.now()).toLocaleString()}`,
        14,
        28,
      );

      autoTable(doc, {
        startY: 35,
        head: [["Category", "Metric", "Value"]],
        body: rows.map((row) => [row.category, row.metric, row.value]),
        headStyles: { fillColor: [29, 60, 47], textColor: 255, fontSize: 9 },
        bodyStyles: { fontSize: 9 },
        alternateRowStyles: { fillColor: [249, 250, 251] },
      });

      doc.save(`dashboard_overview_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (error) {
      console.error(error);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section>
      <DashboardMotionStyles />
      <main className="flex-1 flex flex-col bg-[#EEF8F5] h-full overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div
            className="flex justify-between items-end mb-8"
            style={{ animation: "dashboardFadeUp 320ms ease-out both" }}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">
                Dashboard Overview
              </h1>
              <p className="text-secondary mt-1">
                Key metrics and system performance metrics.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setRefreshKey((value) => value + 1)}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-primary hover:text-primary"
              >
                <span className="material-icons text-sm">refresh</span>
                Refresh
              </button>
              <button
                onClick={handleExportReport}
                disabled={exporting}
                className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-green-900 transition-colors shadow-lg shadow-green-900/20 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span className="material-icons text-sm">download</span>
                {exporting ? "Exporting..." : "Export Report"}
              </button>
            </div>
          </div>

          <StatsCards onNavigate={onNavigate} refreshKey={refreshKey} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <UserTierChart refreshKey={refreshKey} />
            <SystemStatus refreshKey={refreshKey} />
          </div>
          <ActiveUserTrend refreshKey={refreshKey} />
        </div>
      </main>
      <Footer />
    </section>
  );
};

export default DashboardOverview;
