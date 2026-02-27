import React from "react";

interface ActivityItem {
  id: number;
  content: React.ReactNode;
  time: string;
  iconBg: string;
  iconColor: string;
  icon?: string;
  imageUrl?: string;
}

const activities: ActivityItem[] = [
  {
    id: 1,
    content: (
      <>
        <span className="font-semibold">Maria Santos</span> submitted a new
        recipe <span className="font-medium text-primary">Chicken Tinola</span>
      </>
    ),
    time: "2 mins ago",
    iconBg: "bg-primary/10",
    iconColor: "text-primary",
    icon: "restaurant",
  },
  {
    id: 2,
    content: (
      <>
        Recipe <span className="font-medium">Pork Sisig</span> was reported for
        incorrect info.
      </>
    ),
    time: "15 mins ago",
    iconBg: "bg-amber-100",
    iconColor: "text-amber-600",
    icon: "flag",
  },
  {
    id: 3,
    content: (
      <>
        <span className="font-semibold">Juan Dela Cruz</span> joined HAIN.
      </>
    ),
    time: "1 hour ago",
    iconBg: "bg-green-100",
    iconColor: "text-green-600",
    icon: "person_add",
  },
  {
    id: 4,
    content: (
      <>
        System approved <span className="font-medium">Vegetable Kare-Kare</span>{" "}
        automatically.
      </>
    ),
    time: "3 hours ago",
    iconBg: "",
    iconColor: "",
    imageUrl:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuCttso82Fb-6-aIsZW99UrfgbBu56VH-RX5fzxr8IgyTUpjgaYtC6Hz3CeHmpa4x307pkwrrz2xvMUvvqy47fXezkpTcy4qDkoGiFQ6nPhhmo5YHK6f7U4bnbMrxxs1FjgBwnV_tNSB3Sfzr2tOecB_USNo8Cg_ajyy0aYgN-7opGB1wVlVkT-FLej-uM2N2HZe5A952lqOTOVCT-bbNC6hQtytG2hkr9jstWtoUECtsxN84DZS6iKL1_9XntLaAqz6YZrDwU_CsA",
  },
  {
    id: 5,
    content: (
      <>
        High server load detected in region{" "}
        <span className="font-mono text-xs bg-slate-100 px-1 rounded">
          ASIA-SE1
        </span>
      </>
    ),
    time: "4 hours ago",
    iconBg: "bg-red-100",
    iconColor: "text-red-600",
    icon: "warning",
  },
];

const RecentActivity: React.FC = () => {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm h-full flex flex-col">
      <div className="p-6 border-b border-slate-100 flex justify-between items-center">
        <h3 className="text-lg font-bold text-primary">Recent Activity</h3>
        <button className="text-primary text-sm font-medium hover:underline">
          View All
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activities.map((activity) => (
          <div
            key={activity.id}
            className="flex gap-3 items-start hover:bg-slate-50 p-2 rounded-lg transition-colors"
          >
            {activity.imageUrl ? (
              <img
                src={activity.imageUrl}
                alt="Activity thumbnail"
                className="w-8 h-8 rounded-full object-cover mt-1 flex-shrink-0"
              />
            ) : (
              <div
                className={`w-8 h-8 rounded-full ${activity.iconBg} flex items-center justify-center flex-shrink-0 mt-1`}
              >
                <span
                  className={`material-icons ${activity.iconColor} text-sm`}
                >
                  {activity.icon}
                </span>
              </div>
            )}
            <div>
              <p className="text-sm text-slate-800">{activity.content}</p>
              <p className="text-xs text-slate-400 mt-1">{activity.time}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RecentActivity;
