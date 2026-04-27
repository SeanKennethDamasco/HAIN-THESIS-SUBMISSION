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

const TYPE_TABS: { type: PostType; label: string; icon: string }[] = [
  { type: "standard", label: "Standard Posts", icon: "photo_library" },
  { type: "recipe", label: "Recipe Posts", icon: "menu_book" },
];

const ContentModeration = ({
  initialType = "standard",
}: {
  initialType?: PostType;
}) => {
  const [activeType, setActiveType] = useState<PostType>(initialType);
  const [search, setSearch] = useState("");
  const [counts, setCounts] = useState<Record<PostType, number>>({
    standard: 0,
    recipe: 0,
  });

  React.useEffect(() => {
    setActiveType(initialType);
  }, [initialType]);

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
            Review and manage user-generated content for compliance and quality.
          </p>
        </div>

        {/* Toggle Buttons — upper right */}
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
                    : "bg-white text-gray-500 border border-gray-200 hover:border-primary hover:text-primary hover:shadow-sm"
                }`}
              >
                <span className="material-icons text-[16px]">{icon}</span>
                {label}
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full font-bold ${
                    active ? "bg-white/20 text-white" : "bg-gray-100 text-gray-500"
                  }`}
                >
                  {counts[type]}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* ── Search Bar ── */}
      <MotionPanel className="px-6 md:px-8 pb-4" delayMs={80}>
        <PostSearchBar search={search} onSearchChange={setSearch} />
      </MotionPanel>

      {/* ── Card List ── */}
      <style>{`#cm-feed::-webkit-scrollbar { display: none; }`}</style>
      <main
        id="cm-feed"
        className="flex-1 overflow-y-auto px-6 md:px-8 pb-4"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" } as React.CSSProperties}
      >
        <PostModerationList
          activeType={activeType}
          search={search}
          onCountsChange={setCounts}
        />
      </main>

      <Footer />
    </section>
  );
};

export default ContentModeration;
