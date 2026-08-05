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
    <div className="flex border-b border-slate-200 mb-6 overflow-x-auto">
      {tabs.map((tab) => (
        <button
          key={tab.view}
          onClick={() => onViewChange(tab.view)}
          className={`px-6 py-3 text-[14px] whitespace-nowrap transition-all duration-200 ${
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
