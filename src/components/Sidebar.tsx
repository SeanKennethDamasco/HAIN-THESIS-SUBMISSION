import {
  LayoutDashboard,
  Users,
  FileText,
  Activity,
  BarChart3,
  Settings,
} from "lucide-react";
import HainLogo from "../assets/hain_logo.png";

/* =======================
   Types
======================= */
type View = "dashboard" | "users" | "content" | "system" | "analytics";

interface SidebarProps {
  activeView: View;
  onViewChange: (view: View) => void;
}

interface MenuItem {
  id: View;
  icon: React.ElementType;
  label: string;
}

/* =======================
   Component
======================= */
export function Sidebar({ activeView, onViewChange }: SidebarProps) {
  const menuItems: MenuItem[] = [
    { id: "dashboard", icon: LayoutDashboard, label: "Dashboard" },
    { id: "users", icon: Users, label: "User Management" },
    { id: "content", icon: FileText, label: "Content Moderation" },
    { id: "system", icon: Activity, label: "System Health" },
    { id: "analytics", icon: BarChart3, label: "Analytics" },
  ];

  return (
    <aside className="w-64 bg-[#1B4332] border-r border-[#e8e2d527] flex flex-col">
      <div className="p-6 border-b border-[#e8e2d531]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-[#ffffff] to-[#f15112] rounded-lg flex items-center justify-center">
            <img src={HainLogo} alt="" />
          </div>
          <div>
            <h1 className="font-bold text-[#ffffff]">HAIN</h1>
            <p className="text-xs text-[#6B6B6B]">Admin Dashboard</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-4">
        <ul className="space-y-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;

            return (
              <li key={item.id}>
                <button
                  onClick={() => onViewChange(item.id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${
                    isActive
                      ? "bg-[#ffffff28] text-white shadow-md"
                      : "text-[#6B6B6B] hover:bg-[#FAF7F2]"
                  }`}
                >
                  <Icon size={20} />
                  <span className="font-medium">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="p-4 border-t border-[#E8E2D5]">
        <button className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-[#6B6B6B] hover:bg-[#FAF7F2] transition-all">
          <Settings size={20} />
          <span className="font-medium">Settings</span>
        </button>
      </div>
    </aside>
  );
}
