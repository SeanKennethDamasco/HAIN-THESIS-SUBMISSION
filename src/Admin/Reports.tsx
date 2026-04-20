import { useState } from "react";
import Footer from "../components/Footer";
import PostReports from "../components/ReportComponents/PostReports";
import RecipeReports from "../components/ReportComponents/RecipeReports";
import CommentReports from "../components/ReportComponents/CommentReports";
import UserReports from "../components/ReportComponents/UserReports";
import ReportsNavbar from "../components/ReportComponents/ReportsNavbar";

type ReportView = "posts" | "recipes" | "comments" | "users";

interface ReportsProps {
  onSubViewChange?: (view: string) => void;
}

const Reports = ({ onSubViewChange }: ReportsProps) => {
  const [activeView, setActiveView] = useState<ReportView>("posts");

  const handleViewChange = (view: ReportView) => {
    setActiveView(view);
    onSubViewChange?.(view);
  }

  return (
    <section
      className="flex flex-col bg-[#EEF8F5]"
      style={{ minHeight: "calc(100vh - 4rem)" }}
    >
      <main className="relative flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          <div className="flex flex-row justify-between items-end mb-8">
            <div>
              <h1 className="text-2xl font-bold text-primary">
                System Reports
              </h1>
              <p className="text-secondary mt-1">
                Manage and moderate user-reported content across the HAIN platform.
              </p>
            </div>
          </div>

          <ReportsNavbar activeView={activeView} onViewChange={handleViewChange} />

          {activeView === "posts" && <PostReports />}
          {activeView === "recipes" && <RecipeReports />}
          {activeView === "comments" && <CommentReports />}
          {activeView === "users" && <UserReports />}
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default Reports;
