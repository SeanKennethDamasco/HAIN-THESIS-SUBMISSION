import React, { useState } from "react";
import Footer from "../components/Footer";
import {
  DashboardMotionStyles,
  fadeUpStyle,
  MotionPanel,
} from "../components/DashboardOverview/DashboardMotion";
import PostSearchBar from "../components/PostsComponents/PostSearchBard";
import PostModerationList from "../components/PostsComponents/PostModerationList";
import { type PostType } from "../components/PostsComponents/PostsNavbar";
import ScannerPanel from "../components/ContentModerationComp/ScannerPanel";
import FlaggedQueuePanel from "../components/ContentModerationComp/FlaggedQueuePanel";
import SuggestionsPanel from "../components/ContentModerationComp/SuggestionsPanel";

type MainTab = "review" | "scanner" | "queue" | "suggestions";

const MAIN_TABS: { id: MainTab; label: string; icon: string }[] = [
  { id: "review",      label: "Post Review",     icon: "rate_review" },
  { id: "scanner",     label: "Auto Scanner",     icon: "manage_search" },
  { id: "queue",       label: "Flagged Queue",    icon: "flag" },
  { id: "suggestions", label: "Word Suggestions", icon: "auto_awesome" },
];

const TYPE_TABS: { type: PostType; label: string; icon: string }[] = [
  { type: "standard", label: "Standard Posts", icon: "photo_library" },
  { type: "recipe",   label: "Recipe Posts",   icon: "menu_book" },
];

const ContentModeration = ({
  initialType = "standard",
}: {
  initialType?: PostType;
}) => {
  const [mainTab, setMainTab]     = useState<MainTab>("review");
  const [activeType, setActiveType] = useState<PostType>(initialType);
  const [search, setSearch]       = useState("");
  const [counts, setCounts]       = useState<Record<PostType, number>>({ standard: 0, recipe: 0 });
  const [queueRefreshKey, setQueueRefreshKey] = useState(0);

  React.useEffect(() => { setActiveType(initialType); }, [initialType]);

  return (
    <section className="flex flex-col h-screen bg-[#EEF8F5] overflow-hidden">
      <DashboardMotionStyles />

      {/* ── Header ── */}
      <header
        className="px-6 md:px-8 pt-6 pb-4 flex items-start justify-between gap-4"
        style={fadeUpStyle(0)}
      >
        <div>
          <h1 className="text-2xl font-bold text-primary">Content Moderation</h1>
          <p className="text-sm text-secondary mt-0.5">
            Review content, scan for violations, and manage your banned words list.
          </p>
        </div>

        {/* Post type toggle — only visible on review tab */}
        {mainTab === "review" && (
          <div className="flex items-center gap-2 flex-shrink-0 mt-1">
            {TYPE_TABS.map(({ type, label, icon }) => {
              const active = activeType === type;
              return (
                <button
                  key={type}
                  onClick={() => setActiveType(type)}
                  className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all duration-200 ${
                    active
                      ? "bg-primary text-white shadow-sm"
                      : "bg-white text-slate-500 border border-slate-200 hover:border-primary/40 hover:bg-[#F6FAF8] hover:text-primary hover:shadow-sm"
                  }`}
                >
                  <span className="material-icons text-[15px]">{icon}</span>
                  {label}
                  <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                    active ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500"
                  }`}>
                    {counts[type]}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* ── Main Tab Bar ── */}
      <MotionPanel className="px-6 md:px-8 pb-2" delayMs={60}>
        <div className="flex items-center gap-1 border-b border-slate-200">
          {MAIN_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setMainTab(tab.id)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px ${
                mainTab === tab.id
                  ? "border-primary text-primary"
                  : "border-transparent text-slate-500 hover:bg-white/45 hover:text-primary"
              }`}
            >
              <span className="material-icons text-[15px]">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>
      </MotionPanel>

      {/* ── Content ── */}
      <style>{`#cm-feed::-webkit-scrollbar { display: none; }`}</style>
      <main
        id="cm-feed"
        className="flex-1 overflow-y-auto px-6 md:px-8 pb-4 pt-4"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" } as React.CSSProperties}
      >
        {mainTab === "review" && (
          <>
            <div className="mb-4">
              <PostSearchBar search={search} onSearchChange={setSearch} />
            </div>
            <PostModerationList
              activeType={activeType}
              search={search}
              onCountsChange={setCounts}
            />
          </>
        )}

        {mainTab === "scanner" && (
          <ScannerPanel
            onScanComplete={() => setQueueRefreshKey((k) => k + 1)}
          />
        )}

        {mainTab === "queue" && (
          <FlaggedQueuePanel refreshKey={queueRefreshKey} />
        )}

        {mainTab === "suggestions" && <SuggestionsPanel />}
      </main>

      <Footer />
    </section>
  );
};

export default ContentModeration;
