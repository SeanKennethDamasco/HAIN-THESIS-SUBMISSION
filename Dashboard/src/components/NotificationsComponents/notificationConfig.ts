import type { NotifCategory } from "../../context/NotificationContext";

export type ReportView = "posts" | "recipes" | "comments" | "users";

type NotificationCategoryConfig = {
  label: string;
  materialIcon: string;
  iconClass: string;
  chipClass: string;
  reportView: ReportView;
};

export const NOTIFICATION_CATEGORY_CONFIG: Record<
  NotifCategory,
  NotificationCategoryConfig
> = {
  post: {
    label: "Post Report",
    materialIcon: "article",
    iconClass: "bg-red-50 text-[#B91C1C] ring-1 ring-red-100",
    chipClass: "bg-red-50 text-[#B91C1C]",
    reportView: "posts",
  },
  recipe: {
    label: "Recipe Report",
    materialIcon: "restaurant_menu",
    iconClass: "bg-orange-50 text-[#B45309] ring-1 ring-orange-100",
    chipClass: "bg-orange-50 text-[#B45309]",
    reportView: "recipes",
  },
  comment: {
    label: "Comment Report",
    materialIcon: "chat_bubble_outline",
    iconClass: "bg-blue-50 text-[#1D4ED8] ring-1 ring-blue-100",
    chipClass: "bg-blue-50 text-[#1D4ED8]",
    reportView: "comments",
  },
  user: {
    label: "User Report",
    materialIcon: "person_off",
    iconClass: "bg-[#E6F4EE] text-[#1F7A52] ring-1 ring-[#CBE9DB]",
    chipClass: "bg-[#E6F4EE] text-[#1F7A52]",
    reportView: "users",
  },
};

export const getNotificationConfig = (category: NotifCategory) =>
  NOTIFICATION_CATEGORY_CONFIG[category];
