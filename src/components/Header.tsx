import React from "react";

interface HeaderProps {
  activeView: string;
  subView?: string;
  onBellClick?: () => void;
}

const breadcrumbs: Record<string, { segments: string[] }> = {
  dashboard: { segments: ["Admin", "Overview"] },
  users: { segments: ["Admin", "Management", "Users"] },
  recipes: { segments: ["Admin", "Management", "Recipes"] },
  content: { segments: ["Admin", "Management", "Content Moderation"] },
  reports: { segments: ["Admin", "System", "Reports"] },
  audit: { segments: ["Admin", "System", "Audit Logs"] },
  settings: { segments: ["Admin", "System", "Settings"] },
  notifications: { segments: ["Admin", "System", "Notifications"] },
};

const subViewLabels: Record<string, string> = {
  recipe: "Recipe Posts",
  standard: "Standard Posts",
  posts: "Post Reports",
  recipes: "Recipe Reports",
  comments: "Comment Reports",
  users: "User Reports",
};

const Header: React.FC<HeaderProps> = ({ activeView, subView, onBellClick }) => {
  const { segments } = breadcrumbs[activeView] ?? { segments: ["Admin"] };
  const allSegments = subView ? [...segments, subViewLabels[subView]] : segments;

  return (
    <section className="relative">
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 z-10">
        <div className="flex items-center gap-4">
          <button className="md:hidden text-slate-500 hover:text-primary">
            <span className="material-icons">menu</span>
          </button>
          <nav className="hidden sm:flex text-sm font-medium text-slate-500 items-center">
            {allSegments.map((segment, index) => (
              <span key={index} className="flex items-center">
                {index < allSegments.length - 1 ? (
                  <>
                    <span className="hover:text-slate-800 cursor-pointer">{segment}</span>
                    <span className="mx-2 text-slate-400">/</span>
                  </>
                ) : (
                  <span className="text-primary font-semibold">{segment}</span>
                )}
              </span>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-4">
         
          <button
            onClick={onBellClick}
            className="relative p-2 text-slate-400 hover:text-primary hover:bg-primary/5 rounded-full transition-colors"
          >
            <span className="material-icons">notifications_none</span>
            <span className="absolute top-2 right-2 w-2 h-2 bg-primary-accent rounded-full border-2 border-white"></span>
          </button>
        </div>
      </header>
    </section>
  );
};
export default Header;
