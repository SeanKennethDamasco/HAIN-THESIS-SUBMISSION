type ReportView = "posts" | "recipes" | "comments" | "users";

const tabs: { label: string; view: ReportView }[] = [
  { label: "Post Reports", view: "posts" },
  { label: "Recipe Reports", view: "recipes" },
  { label: "Comment Reports", view: "comments" },
  { label: "User Reports", view: "users" },
];

interface ReportsNavbarProps {
  activeView: ReportView;
  onViewChange: (view: ReportView) => void;
}

const ReportsNavbar = ({ activeView, onViewChange }: ReportsNavbarProps) => {
  return (
    <div className="mb-6 flex overflow-x-auto border-b border-slate-200" role="tablist" aria-label="Report category">
      {tabs.map((tab) => (
        <button
          key={tab.view}
          type="button"
          role="tab"
          aria-selected={activeView === tab.view}
          onClick={() => onViewChange(tab.view)}
          className={`min-h-11 whitespace-nowrap px-5 py-3 text-sm transition-colors ${
            activeView === tab.view
              ? "font-bold border-b-2 border-primary text-primary"
              : "font-bold text-slate-500 hover:text-primary hover:bg-[#E1ECE7]"
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
};

export default ReportsNavbar;
