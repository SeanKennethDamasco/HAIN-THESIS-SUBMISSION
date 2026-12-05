import React, { useState } from "react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import hainLogo from "../assets/hain_logo.png";
import StatsCards, {
  type DashboardNavigationTarget,
} from "../components/DashboardOverview/StatsCard";
import UserTierChart from "../components/DashboardOverview/UserTierChart";
import SystemStatus from "../components/DashboardOverview/SystemStatus";
import ActiveUserTrend from "../components/DashboardOverview/ActiveUserTrend";
import Footer from "../components/Footer";
import ReportExportMonthModal from "../components/ReportExportMonthModal";
import { DashboardMotionStyles } from "../components/DashboardOverview/DashboardMotion";
import ErrorBoundary from "../components/ErrorBoundary";
import { getRoleLabel } from "../constants/adminRoles";
import { useAuth } from "../context/AuthContext";
import { escapeCsvCell } from "../utils/csv";
import { getReportPeriodDateRange } from "../utils/reportDateRange";

interface DashboardExportRow {
  category: string;
  metric: string;
  value: string;
}

interface DashboardChartPoint {
  label: string;
  value?: number;
  opened?: number;
  resolved?: number;
  total?: number;
  successful?: number;
  failed?: number;
}

interface DashboardExportPayload {
  exportedAt?: string;
  rows?: DashboardExportRow[];
  charts?: {
    activeUsers?: DashboardChartPoint[];
    newUsers?: DashboardChartPoint[];
    postsCreated?: DashboardChartPoint[];
    reports?: DashboardChartPoint[];
    aiRequests?: DashboardChartPoint[];
  };
}

interface ReportMonthOption {
  value: string;
  label: string;
  count?: number;
}

const formatReportDate = (value?: string | number | Date | null) =>
  new Date(value ?? Date.now()).toLocaleString("en-PH", {
    year: "numeric",
    month: "long",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

const formatReportMonth = (value: string): string => {
  if (value.includes("..")) {
    const [startMonth, endMonth] = value.split("..");
    return `${formatReportMonth(startMonth)} to ${formatReportMonth(endMonth)}`;
  }

  const date = new Date(`${value}-01T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  const month = date.toLocaleString("en-PH", { month: "long" });
  return `${month}, ${date.getFullYear()}`;
};

const getRowValue = (rows: DashboardExportRow[], metric: string) =>
  rows.find((row) => row.metric === metric)?.value ?? "0";

const getNumericRowValue = (rows: DashboardExportRow[], metric: string) => {
  const value = getRowValue(rows, metric);
  const numericValue = Number(String(value).replace(/[^\d.-]/g, ""));
  return Number.isFinite(numericValue) ? numericValue : 0;
};

const getCategoryRows = (rows: DashboardExportRow[], category: string) =>
  rows.filter((row) => row.category === category);

const loadImageDataUrl = async (url: string) => {
  const response = await fetch(url);
  const blob = await response.blob();

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

const drawFooter = (doc: jsPDF, exportedAt: string) => {
  const pageCount = doc.getNumberOfPages();

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setDrawColor(229, 231, 235);
    doc.line(14, 285, pageWidth - 14, 285);
    doc.setFontSize(7);
    doc.setTextColor(107, 114, 128);
    doc.text("HAIN Admin Dashboard", 14, 291);
    doc.text(`Generated ${formatReportDate(exportedAt)}`, pageWidth / 2, 291, {
      align: "center",
    });
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - 14, 291, {
      align: "right",
    });
  }
};

const drawReportHeader = (doc: jsPDF, logoDataUrl: string | null) => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const headerY = 9;
  const logoSize = 10;
  const gap = logoDataUrl ? 4 : 0;

  doc.setFontSize(11);
  doc.setTextColor(18, 48, 38);
  const title = "HAIN Admin Dashboard";
  const titleWidth = doc.getTextWidth(title);
  const groupWidth = (logoDataUrl ? logoSize + gap : 0) + titleWidth;
  const startX = (pageWidth - groupWidth) / 2;

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, "PNG", startX, headerY, logoSize, logoSize);
  }

  doc.text(title, startX + (logoDataUrl ? logoSize + gap : 0), headerY + 7.5);
  doc.setDrawColor(18, 48, 38);
  doc.setLineWidth(0.8);
  doc.line(14, 27, pageWidth - 14, 27);
};

const getLastAutoTableFinalY = (doc: jsPDF, fallback: number) =>
  (doc as jsPDF & { lastAutoTable?: { finalY?: number } }).lastAutoTable
    ?.finalY ?? fallback;

const drawMetricCard = (
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  label: string,
  value: string,
  accent: [number, number, number],
) => {
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(x, y, width, 22, 2, 2, "F");
  doc.setFillColor(...accent);
  doc.rect(x, y, 2.5, 22, "F");
  doc.setFontSize(7);
  doc.setTextColor(107, 114, 128);
  doc.text(label.toUpperCase(), x + 6, y + 8);
  doc.setFontSize(14);
  doc.setTextColor(17, 24, 39);
  doc.text(String(value), x + 6, y + 17);
};

const drawPieChart = (
  doc: jsPDF,
  title: string,
  segments: Array<{
    label: string;
    value: number;
    color: [number, number, number];
  }>,
  x: number,
  y: number,
) => {
  const filteredSegments = segments.filter((segment) => segment.value > 0);
  const total = filteredSegments.reduce((sum, segment) => sum + segment.value, 0);
  const centerX = x + 26;
  const centerY = y + 32;
  const radius = 15;

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(x, y, 88, 58, 2, 2, "F");
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text(title, x + 6, y + 10);

  if (total <= 0) {
    doc.setFillColor(229, 231, 235);
    doc.circle(centerX, centerY, radius, "F");
  } else {
    let currentAngle = -90;
    filteredSegments.forEach((segment) => {
      const sweep = (segment.value / total) * 360;
      const steps = Math.max(2, Math.ceil(sweep / 8));

      doc.setFillColor(...segment.color);
      for (let step = 0; step < steps; step += 1) {
        const angle1 = currentAngle + (sweep * step) / steps;
        const angle2 = currentAngle + (sweep * (step + 1)) / steps;
        const x1 = centerX + radius * Math.cos((Math.PI / 180) * angle1);
        const y1 = centerY + radius * Math.sin((Math.PI / 180) * angle1);
        const x2 = centerX + radius * Math.cos((Math.PI / 180) * angle2);
        const y2 = centerY + radius * Math.sin((Math.PI / 180) * angle2);
        doc.triangle(centerX, centerY, x1, y1, x2, y2, "F");
      }

      currentAngle += sweep;
    });
  }

  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.7);
  doc.circle(centerX, centerY, radius, "S");

  const legendRows = total > 0 ? filteredSegments : segments;
  legendRows.forEach((segment, index) => {
    const legendY = y + 21 + index * 9;
    const percentage = total > 0 ? Math.round((segment.value / total) * 100) : 0;

    doc.setFillColor(...segment.color);
    doc.rect(x + 51, legendY - 3, 3.5, 3.5, "F");
    doc.setFontSize(7);
    doc.setTextColor(55, 65, 81);
    doc.text(`${segment.label}: ${segment.value} (${percentage}%)`, x + 57, legendY);
  });
};

const drawLineChart = (
  doc: jsPDF,
  title: string,
  data: DashboardChartPoint[],
  lines: Array<{
    key: keyof DashboardChartPoint;
    label: string;
    color: [number, number, number];
  }>,
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  const chartX = x + 9;
  const chartY = y + 17;
  const chartWidth = width - 18;
  const chartHeight = height - 30;
  const values = data.flatMap((point) =>
    lines.map((line) => Number(point[line.key] ?? 0)),
  );
  const maxValue = Math.max(1, ...values);
  const xStep = data.length > 1 ? chartWidth / (data.length - 1) : chartWidth;

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(x, y, width, height, 2, 2, "F");
  doc.setFontSize(9);
  doc.setTextColor(17, 24, 39);
  doc.text(title, x + 6, y + 10);

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  for (let index = 0; index <= 4; index += 1) {
    const gridY = chartY + (chartHeight * index) / 4;
    doc.line(chartX, gridY, chartX + chartWidth, gridY);
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(chartX, chartY, chartX, chartY + chartHeight);
  doc.line(chartX, chartY + chartHeight, chartX + chartWidth, chartY + chartHeight);

  if (data.length === 0) {
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text("No chart data available.", chartX + chartWidth / 2, chartY + chartHeight / 2, {
      align: "center",
    });
  } else {
    lines.forEach((line) => {
      doc.setDrawColor(...line.color);
      doc.setLineWidth(0.8);
      let previousPoint: { x: number; y: number } | null = null;

      data.forEach((point, index) => {
        const numericValue = Number(point[line.key] ?? 0);
        const pointX = chartX + xStep * index;
        const pointY = chartY + chartHeight - (numericValue / maxValue) * chartHeight;

        if (previousPoint) {
          doc.line(previousPoint.x, previousPoint.y, pointX, pointY);
        }

        doc.setFillColor(...line.color);
        doc.circle(pointX, pointY, 0.8, "F");
        previousPoint = { x: pointX, y: pointY };
      });
    });
  }

  const firstLabel = data[0]?.label ?? "";
  const lastLabel = data[data.length - 1]?.label ?? "";
  doc.setFontSize(6);
  doc.setTextColor(100, 116, 139);
  doc.text("0", chartX - 2, chartY + chartHeight, { align: "right" });
  doc.text(String(maxValue), chartX - 2, chartY + 2, { align: "right" });
  if (firstLabel) doc.text(firstLabel, chartX, chartY + chartHeight + 6);
  if (lastLabel) doc.text(lastLabel, chartX + chartWidth, chartY + chartHeight + 6, { align: "right" });

  let legendX = x + 6;
  const legendY = y + height - 5;
  lines.forEach((line) => {
    doc.setFillColor(...line.color);
    doc.rect(legendX, legendY - 2.5, 3, 3, "F");
    doc.setFontSize(6.5);
    doc.setTextColor(55, 65, 81);
    doc.text(line.label, legendX + 4.5, legendY);
    legendX += doc.getTextWidth(line.label) + 12;
  });
};

const DashboardOverview: React.FC<{
  onNavigate?: (target: DashboardNavigationTarget) => void;
}> = ({ onNavigate }) => {
  const { token, admin } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<"pdf" | "csv">("pdf");
  const [exportError, setExportError] = useState("");
  const [showExportMonthModal, setShowExportMonthModal] = useState(false);
  const [loadingExportMonths, setLoadingExportMonths] = useState(false);
  const [availableExportMonths, setAvailableExportMonths] = useState<ReportMonthOption[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const openDashboardExportModal = async (format: "pdf" | "csv") => {
    if (!token || exporting) return;

    setExportFormat(format);
    setExportError("");
    setShowExportMonthModal(true);
    setLoadingExportMonths(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/stats/dashboard-export-months`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error("Unable to load report periods");
      setAvailableExportMonths(Array.isArray(data?.months) ? data.months : []);
    } catch (error) {
      console.error(error);
      setAvailableExportMonths([]);
      setExportError("Unable to load analytics periods. Please retry.");
    } finally {
      setLoadingExportMonths(false);
    }
  };

  const exportDashboardReport = async (reportMonth: string) => {
    if (!token || exporting) return;

    setExporting(true);
    try {
      const periodRange = getReportPeriodDateRange(reportMonth);
      const params = new URLSearchParams({
        startDate: periodRange.startDate,
        endDate: periodRange.endDate,
      });
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/stats/dashboard-export?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        throw new Error("Failed to export dashboard report");
      }

      const data: DashboardExportPayload = await res.json();
      const rows: DashboardExportRow[] = Array.isArray(data.rows) ? data.rows : [];
      if (exportFormat === "csv") {
        const period = formatReportMonth(reportMonth);
        const csvRows = [
          ["Category", "Metric", "Value"],
          ...rows.map((row) => [row.category, row.metric, row.value]),
        ];
        const cell = (value: unknown) => escapeCsvCell(String(value ?? ""));
        const csv = [
          ["HAIN Dashboard Analytics", period].map(cell).join(","),
          ["Date range", `${periodRange.startDate} to ${periodRange.endDate}`].map(cell).join(","),
          ...csvRows.map((row) => row.map(cell).join(",")),
        ].join("\r\n");
        const link = document.createElement("a");
        const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
        link.href = url;
        link.download = `dashboard_analytics_${reportMonth.replace(/\.\./g, "_to_")}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        return;
      }
      const charts = data.charts ?? {};
      const exportedAt = data.exportedAt ?? new Date().toISOString();
      const exportedBy =
        [admin?.first_name, admin?.last_name].filter(Boolean).join(" ") ||
        admin?.email ||
        "Current Admin";

      const doc = new jsPDF();
      const logoDataUrl = await loadImageDataUrl(hainLogo).catch(() => null);
      const reportDate = formatReportDate(exportedAt);

      drawReportHeader(doc, logoDataUrl);

      doc.setFontSize(21);
      doc.setTextColor(17, 24, 39);
      doc.text("Dashboard Overview Report", 14, 35);
      doc.setFontSize(9);
      doc.setTextColor(107, 114, 128);
      doc.text("Administrative analytics summary for users, recipes, reports, and system health.", 14, 42);

      autoTable(doc, {
        startY: 49,
        theme: "plain",
        styles: {
          cellPadding: 1.6,
          fontSize: 8,
          overflow: "linebreak",
          textColor: [55, 65, 81],
        },
        body: [
          ["Date Generated", reportDate, "Module", "Dashboard Overview"],
          ["Report Period", formatReportMonth(reportMonth), "Date Scope", "Selected Period"],
          ["Exported By", exportedBy, "Role", getRoleLabel(admin?.role)],
          ["Report Format", "PDF", "Application", "HAIN"],
        ],
        columnStyles: {
          0: { fontStyle: "bold", textColor: [17, 24, 39], cellWidth: 30 },
          1: { cellWidth: 66 },
          2: { fontStyle: "bold", textColor: [17, 24, 39], cellWidth: 24 },
          3: { cellWidth: 50 },
        },
      });
      const summaryY = getLastAutoTableFinalY(doc, 69) + 12;

      const totalUsers = getRowValue(rows, "Total Registered Users");
      const activeUsers = getRowValue(rows, "Active Users (Last 28 Days)");
      const openReports = getRowValue(rows, "Open Reports");
      const health = getRowValue(rows, "System Health");
      const pendingRecipes = getNumericRowValue(rows, "Pending Recipe Posts");
      const rejectedRecipes = getNumericRowValue(rows, "Rejected Recipe Posts");
      const revisionRecipes = getNumericRowValue(rows, "Revision Requested Recipes");
      const pendingReports = getNumericRowValue(rows, "Pending Reports");
      const underReviewReports = getNumericRowValue(rows, "Reports Under Review");
      const resolvedReports = getNumericRowValue(rows, "Resolved Reports");
      const highPriorityReports = getNumericRowValue(rows, "High Priority Reports");
      const freeUsers = getNumericRowValue(rows, "Free Tier Users");
      const basicUsers = getNumericRowValue(rows, "Basic Tier Users");
      const proUsers = getNumericRowValue(rows, "Pro Tier Users");

      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      doc.text("Executive Summary", 14, summaryY);
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      const summaryLines = doc.splitTextToSize(
        `The dashboard currently records ${totalUsers} registered users, ${activeUsers} user activity entries in the last 28 days, and ${openReports} open reports. System health is marked as ${health}. Recipe moderation has ${pendingRecipes} pending, ${rejectedRecipes} rejected, and ${revisionRecipes} revision-requested items.`,
        182,
      );
      doc.text(summaryLines, 14, summaryY + 7, { lineHeightFactor: 1.4 });

      const metricY = summaryY + 15 + summaryLines.length * 4;
      const visualTitleY = metricY + 38;

      drawMetricCard(doc, 14, metricY, 42, "Total Users", totalUsers, [20, 83, 45]);
      drawMetricCard(doc, 61, metricY, 42, "Active Users", activeUsers, [14, 116, 144]);
      drawMetricCard(doc, 108, metricY, 42, "Open Reports", openReports, [180, 83, 9]);
      drawMetricCard(doc, 155, metricY, 42, "System Health", health, [29, 78, 216]);

      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      doc.text("Visual Analytics", 14, visualTitleY);

      drawPieChart(
        doc,
        "Reports Status",
        [
          { label: "Pending", value: pendingReports, color: [180, 83, 9] },
          { label: "Under Review", value: underReviewReports, color: [14, 116, 144] },
          { label: "Resolved", value: resolvedReports, color: [20, 83, 45] },
        ],
        14,
        visualTitleY + 7,
      );

      drawPieChart(
        doc,
        "User Tier Distribution",
        [
          { label: "Free", value: freeUsers, color: [20, 83, 45] },
          { label: "Basic", value: basicUsers, color: [76, 154, 117] },
          { label: "Pro", value: proUsers, color: [155, 203, 177] },
        ],
        109,
        visualTitleY + 7,
      );

      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      const operationalTitleY = visualTitleY + 77;
      doc.text("Operational Details", 14, operationalTitleY);

      autoTable(doc, {
        startY: operationalTitleY + 6,
        head: [["Category", "Metric", "Value"]],
        body: rows.map((row) => [row.category, row.metric, row.value]),
        margin: { left: 14, right: 14, bottom: 17 },
        headStyles: { fillColor: [18, 48, 38], textColor: 255, fontSize: 8 },
        bodyStyles: { fontSize: 8, overflow: "linebreak", textColor: [55, 65, 81] },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 34, fontStyle: "bold" },
          1: { cellWidth: 100 },
          2: { cellWidth: 48 },
        },
      });

      doc.addPage();
      drawReportHeader(doc, logoDataUrl);
      doc.setFontSize(17);
      doc.setTextColor(17, 24, 39);
      doc.text("Trend Analytics", 14, 30);
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      doc.text("Line graphs are generated from the selected report period.", 14, 37);

      drawLineChart(
        doc,
        "Daily Active Users",
        charts.activeUsers ?? [],
        [{ key: "value", label: "Active users", color: [15, 118, 110] }],
        14,
        45,
        88,
        62,
      );
      drawLineChart(
        doc,
        "New Users",
        charts.newUsers ?? [],
        [{ key: "value", label: "New users", color: [37, 99, 235] }],
        109,
        45,
        88,
        62,
      );
      drawLineChart(
        doc,
        "Posts Created",
        charts.postsCreated ?? [],
        [{ key: "value", label: "Posts", color: [180, 83, 9] }],
        14,
        115,
        88,
        62,
      );
      drawLineChart(
        doc,
        "Reports Flow",
        charts.reports ?? [],
        [
          { key: "opened", label: "Opened", color: [220, 38, 38] },
          { key: "resolved", label: "Resolved", color: [22, 163, 74] },
        ],
        109,
        115,
        88,
        62,
      );
      drawLineChart(
        doc,
        "AI Requests",
        charts.aiRequests ?? [],
        [
          { key: "total", label: "Total", color: [124, 58, 237] },
          { key: "successful", label: "Successful", color: [22, 163, 74] },
          { key: "failed", label: "Failed", color: [220, 38, 38] },
        ],
        14,
        185,
        183,
        62,
      );

      doc.addPage();
      drawReportHeader(doc, logoDataUrl);

      doc.setFontSize(17);
      doc.setTextColor(17, 24, 39);
      doc.text("Report Sections", 14, 30);
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      doc.text(
        "Grouped details below make the export easier to review by department or module.",
        14,
        37,
      );

      const groupedTables = [
        { title: "Users and Engagement", rows: [...getCategoryRows(rows, "Users"), ...getCategoryRows(rows, "Engagement")] },
        { title: "Recipes and Content", rows: getCategoryRows(rows, "Recipes") },
        { title: "Reports and Moderation", rows: getCategoryRows(rows, "Reports") },
        { title: "Mobile Health", rows: getCategoryRows(rows, "Mobile Health") },
        { title: "AI Health", rows: getCategoryRows(rows, "AI Health") },
        { title: "System Diagnostics", rows: getCategoryRows(rows, "System") },
      ].filter((section) => section.rows.length > 0);

      groupedTables.forEach((section) => {
        doc.addPage();
        drawReportHeader(doc, logoDataUrl);

        doc.setFontSize(10);
        doc.setTextColor(17, 24, 39);
        doc.text(section.title, 14, 36);
        autoTable(doc, {
          startY: 42,
          theme: "grid",
          head: [["Metric", "Value"]],
          body: section.rows.map((row) => [row.metric, row.value]),
          margin: { left: 14, right: 14, bottom: 17 },
          headStyles: { fillColor: [229, 231, 235], textColor: [17, 24, 39], fontSize: 8 },
          bodyStyles: { fontSize: 8, overflow: "linebreak", textColor: [55, 65, 81] },
          columnStyles: {
            0: { cellWidth: 120 },
            1: { cellWidth: 62 },
          },
        });
      });

      doc.addPage();
      drawReportHeader(doc, logoDataUrl);
      const sectionY = 36;
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(14, sectionY, 182, 25, 2, 2, "F");
      doc.setFontSize(9);
      doc.setTextColor(17, 24, 39);
      doc.text("Notes", 20, sectionY + 9);
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      doc.text(
        `High priority reports: ${highPriorityReports}. Review open reports and system warnings before archiving this export.`,
        20,
        sectionY + 17,
        { maxWidth: 168 },
      );

      drawFooter(doc, exportedAt);

      doc.save(`dashboard_overview_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (error) {
      console.error(error);
      setExportError("Unable to export dashboard analytics. Please retry.");
    } finally {
      setExporting(false);
      setShowExportMonthModal(false);
    }
  };

  return (
    <section>
      <DashboardMotionStyles />
      <main className="relative flex h-full flex-1 flex-col overflow-hidden bg-[var(--hain-paper)]">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div
            className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
            style={{ animation: "dashboardFadeUp 320ms ease-out both" }}
          >
            <div>
              <h1 className="min-w-0 [overflow-wrap:anywhere] text-2xl font-bold text-primary">Operations overview</h1>
              <p className="mt-1 max-w-[65ch] text-secondary">
                Review what needs attention, then use the workspace shortcuts to take action.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => setRefreshKey((value) => value + 1)}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-primary hover:text-primary active:translate-y-px"
              >
                <span className="material-icons text-sm">refresh</span>
                Refresh
              </button>
              <button
                onClick={() => openDashboardExportModal("pdf")}
                disabled={exporting}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-lg shadow-green-900/20 transition-colors hover:bg-green-900 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="material-icons text-sm">download</span>
                {exporting ? "Exporting..." : "Export Report"}
              </button>
              <button onClick={() => openDashboardExportModal("csv")} disabled={exporting} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-primary disabled:opacity-60">Export CSV</button>
            </div>
          </div>

          <ErrorBoundary label="Overview statistics" variant="card">
            <StatsCards onNavigate={onNavigate} refreshKey={refreshKey} />
          </ErrorBoundary>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ErrorBoundary label="User tier distribution" variant="card">
              <UserTierChart refreshKey={refreshKey} />
            </ErrorBoundary>
            <ErrorBoundary label="System status" variant="card">
              <SystemStatus refreshKey={refreshKey} />
            </ErrorBoundary>
          </div>
          <ErrorBoundary label="Active users trend" variant="card">
            <ActiveUserTrend refreshKey={refreshKey} />
          </ErrorBoundary>
        </div>
      </main>
      <ReportExportMonthModal
        open={showExportMonthModal}
        title={`Export Dashboard Report (${exportFormat.toUpperCase()})`}
        loading={exporting}
        loadingMonths={loadingExportMonths}
        availableMonths={availableExportMonths}
        onClose={() => setShowExportMonthModal(false)}
        onConfirm={exportDashboardReport}
      />
      {exportError && <p role="alert" className="sr-only">{exportError}</p>}
      <Footer />
    </section>
  );
};

export default DashboardOverview;
