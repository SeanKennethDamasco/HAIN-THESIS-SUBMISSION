import React from "react";

type PostView = "pending" | "accepted" | "rejected";

const tabs: { label: string; view: PostView }[] = [
  { label: "Pending Approval (12)", view: "pending" },
  { label: "Accepted", view: "accepted" },
  { label: "Rejected", view: "rejected" },
];

interface PostsNavbarProps {
  activeView: PostView;
  onViewChange: (view: PostView) => void;
}

const PostsNavbar: React.FC<PostsNavbarProps> = ({
  activeView,
  onViewChange,
}) => {
  return (
    <div className="flex border-b border-slate-200 mb-6 overflow-x-auto">
      {tabs.map((tab) => (
        <button
          key={tab.view}
          onClick={() => onViewChange(tab.view)}
          className={`px-6 py-3 text-[14px] whitespace-nowrap transition-colors ${
            activeView === tab.view
              ? "font-bold border-b-2 border-primary text-primary"
              : "font-bold text-slate-500 hover:text-primary"
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
};

export default PostsNavbar;
export type { PostView };
