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
import SuggestionsPanel from "../components/ContentModerationComp/SuggestionsPanel";

type MainTab = "review" | "scanner" | "suggestions";

const MAIN_TABS: { id: MainTab; label: string; icon: string }[] = [
  { id: "review",      label: "Post Review",     icon: "rate_review" },
  { id: "scanner",     label: "Scanner",          icon: "manage_search" },
  { id: "suggestions", label: "Word Suggestions", icon: "auto_awesome" },
];

const TYPE_TABS: { type: PostType; label: string }[] = [
  { type: "standard", label: "Standard Posts" },
  { type: "recipe",   label: "Recipe Posts" },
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

  React.useEffect(() => { setActiveType(initialType); }, [initialType]);

  return (
    <section className="flex h-screen flex-col overflow-hidden bg-[var(--hain-paper)]">
      <DashboardMotionStyles />

      {/* ── Header ── */}
      <header
        className="flex flex-col gap-4 px-6 pb-4 pt-6 md:px-8 lg:flex-row lg:items-start lg:justify-between"
        style={fadeUpStyle(0)}
      >
        <div>
          <h1 className="text-2xl font-bold text-primary">Content Moderation</h1>
          <p className="mt-1 max-w-[65ch] text-sm text-secondary">
            Triage pending content, scan for violations, and maintain moderation guidance.
          </p>
        </div>

        {/* Post type toggle — only visible on review tab */}
        {mainTab === "review" && (
          <div className="flex max-w-full gap-2 overflow-x-auto pb-1 lg:mt-1" role="tablist" aria-label="Post type">
            {TYPE_TABS.map(({ type, label }) => {
              const active = activeType === type;
              return (
                <button
                  key={type}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveType(type)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? "bg-primary text-white shadow-sm"
                      : "bg-white text-slate-500 border border-slate-200 hover:border-primary/40 hover:bg-[#F6FAF8] hover:text-primary hover:shadow-sm"
                  }`}
                >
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
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist" aria-label="Moderation workspace">
          {MAIN_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mainTab === tab.id}
              onClick={() => setMainTab(tab.id)}
              className={`-mb-px inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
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
          <ScannerPanel />
        )}

        {mainTab === "suggestions" && <SuggestionsPanel />}
      </main>

      <Footer />
    </section>
  );
};

export default ContentModeration;
