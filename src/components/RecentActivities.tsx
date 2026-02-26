import React from "react";

interface ActivityItem {
  id: number;
  type: "recipe" | "flag" | "user_join" | "approval" | "warning";
  content: React.ReactNode;
  time: string;
  imgSrc?: string;
}

const activities: ActivityItem[] = [
  {
    id: 1,
    type: "recipe",
    content: (
      <>
        <span className="font-semibold">Maria Santos</span> submitted a new
        recipe <span className="font-medium text-primary">Chicken Tinola</span>
      </>
    ),
    time: "2 mins ago",
  },
  {
    id: 2,
    type: "flag",
    content: (
      <>
        Recipe <span className="font-medium">Pork Sisig</span> was reported for
        incorrect info.
      </>
    ),
    time: "15 mins ago",
  },
  {
    id: 3,
    type: "user_join",
    content: (
      <>
        <span className="font-semibold">Juan Dela Cruz</span> joined HAIN.
      </>
    ),
    time: "1 hour ago",
  },
  {
    id: 4,
    type: "approval",
    content: (
      <>
        System approved <span className="font-medium">Vegetable Kare-Kare</span>{" "}
        automatically.
      </>
    ),
    time: "3 hours ago",
    imgSrc:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuCttso82Fb-6-aIsZW99UrfgbBu56VH-RX5fzxr8IgyTUpjgaYtC6Hz3CeHmpa4x307pkwrrz2xvMUvvqy47fXezkpTcy4qDkoGiFQ6nPhhmo5YHK6f7U4bnbMrxxs1FjgBwnV_tNSB3Sfzr2tOecB_USNo8Cg_ajyy0aYgN-7opGB1wVlVkT-FLej-uM2N2HZe5A952lqOTOVCT-bbNC6hQtytG2hkr9jstWtoUECtsxN84DZS6iKL1_9XntLaAqz6YZrDwU_CsA",
  },
  {
    id: 5,
    type: "warning",
    content: (
      <>
        High server load detected in region{" "}
        <span className="font-mono text-xs bg-slate-100 dark:bg-slate-700 px-1 rounded">
          ASIA-SE1
        </span>
      </>
    ),
    time: "4 hours ago",
  },
];

const iconMap: Record<
  ActivityItem["type"],
  { bg: string; icon: string; color: string }
> = {
  recipe: { bg: "bg-primary/10", icon: "restaurant", color: "text-primary" },
  flag: {
    bg: "bg-amber-100 dark:bg-amber-900/30",
    icon: "flag",
    color: "text-amber-600",
  },
  user_join: {
    bg: "bg-green-100 dark:bg-green-900/30",
    icon: "person_add",
    color: "text-green-600",
  },
  approval: { bg: "", icon: "", color: "" }, // uses image
  warning: {
    bg: "bg-red-100 dark:bg-red-900/30",
    icon: "warning",
    color: "text-red-600",
  },
};

const RecentActivity: React.FC = () => {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm h-full flex flex-col">
      <div className="p-6 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
        <h3 className="text-lg font-bold text-primary dark:text-white">
          Recent Activity
        </h3>
        <button className="text-primary-accent text-sm font-medium hover:underline">
          View All
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activities.map((activity) => {
          const meta = iconMap[activity.type];
          return (
            <div
              key={activity.id}
              className="flex gap-3 items-start group hover:bg-slate-50 dark:hover:bg-slate-700/50 p-2 rounded-lg transition-colors"
            >
              {activity.type === "approval" && activity.imgSrc ? (
                <img
                  src={activity.imgSrc}
                  alt="Food thumbnail"
                  className="w-8 h-8 rounded-full object-cover mt-1 flex-shrink-0"
                />
              ) : (
                <div
                  className={`w-8 h-8 rounded-full ${meta.bg} flex items-center justify-center flex-shrink-0 mt-1`}
                >
                  <span className={`material-icons ${meta.color} text-sm`}>
                    {meta.icon}
                  </span>
                </div>
              )}
              <div>
                <p className="text-sm text-slate-800 dark:text-slate-200">
                  {activity.content}
                </p>
                <p className="text-xs text-slate-400 mt-1">{activity.time}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default RecentActivity;
