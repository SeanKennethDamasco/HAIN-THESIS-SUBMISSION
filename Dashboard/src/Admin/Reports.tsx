import { useEffect, useState } from "react";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";
import PostReports from "../components/ReportComponents/PostReports";
import RecipeReports from "../components/ReportComponents/RecipeReports";
import CommentReports from "../components/ReportComponents/CommentReports";
import UserReports from "../components/ReportComponents/UserReports";
import ReportsNavbar from "../components/ReportComponents/ReportsNavbar";

type ReportView = "posts" | "recipes" | "comments" | "users";

interface ReportsProps {
  onSubViewChange?: (view: string) => void;
  initialView?: ReportView;
  initialReportId?: string;
  navigationKey?: number;
}

const Reports = ({
  onSubViewChange,
  initialView = "posts",
  initialReportId,
  navigationKey = 0,
}: ReportsProps) => {
  const [activeView, setActiveView] = useState<ReportView>(initialView);
  const [allowInitialOpen, setAllowInitialOpen] = useState(Boolean(initialReportId));

  useEffect(() => {
    setActiveView(initialView);
    setAllowInitialOpen(Boolean(initialReportId));
    onSubViewChange?.(initialView);
  }, [initialView, initialReportId, navigationKey, onSubViewChange]);

  const handleViewChange = (view: ReportView) => {
    setAllowInitialOpen(false);
    setActiveView(view);
    onSubViewChange?.(view);
  }

  const activeInitialReportId =
    allowInitialOpen && activeView === initialView ? initialReportId : undefined;

  return (
    <section
      className="flex flex-col bg-[var(--hain-paper)]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <DashboardMotionStyles />
      <style>
        {`
          .report-row {
            animation: dashboardFadeUp 240ms ease-out both;
          }
        `}
      </style>
      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          <div
            className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
            style={fadeUpStyle(0)}
          >
            <div>
              <h1 className="text-2xl font-bold text-primary">Reports</h1>
              <p className="mt-1 max-w-[65ch] text-secondary">
                Review user reports by target type and keep each case moving toward a documented outcome.
              </p>
            </div>
          </div>

          <MotionPanel delayMs={70}>
            <ReportsNavbar activeView={activeView} onViewChange={handleViewChange} />
          </MotionPanel>

          <MotionPanel key={activeView} delayMs={110}>
            {activeView === "posts" && (
              <PostReports
                initialReportId={activeInitialReportId}
                navigationKey={navigationKey}
              />
            )}
            {activeView === "recipes" && (
              <RecipeReports
                initialReportId={activeInitialReportId}
                navigationKey={navigationKey}
              />
            )}
            {activeView === "comments" && (
              <CommentReports
                initialReportId={activeInitialReportId}
                navigationKey={navigationKey}
              />
            )}
            {activeView === "users" && (
              <UserReports
                initialReportId={activeInitialReportId}
                navigationKey={navigationKey}
              />
            )}
          </MotionPanel>
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default Reports;
