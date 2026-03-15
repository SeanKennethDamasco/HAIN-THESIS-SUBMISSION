import React from "react";
import NotificationModal from "./notificationModal";
import { useState } from "react";
import hainLogo from "../assets/HAINLOGOHAIN.png"


interface HeaderProps {
  activeView: string;
}

const breadcrumbs: Record<string, { segments: string[] }> = {
  dashboard: { segments: ["Admin", "Overview"] },
  users: { segments: ["Admin", "Management", "Users"] },
  content: { segments: ["Admin", "Management", "Content Moderation"] },
  reports: { segments: ["Admin", "System", "Reports"] },
  settings: { segments: ["Admin", "System", "Settings"] },
};

const Header: React.FC<HeaderProps> = ({ activeView }) => {
  const { segments } = breadcrumbs[activeView] ?? { segments: ["Admin"] };
  const [notifModal,setNotifModal] = useState(false)

  const handleNotifButton = () => {
    setNotifModal(prev => !prev)
  }

  return (
    <section>
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-6 z-10">
        {/* Left: Breadcrumb */}
        <div className="flex items-center gap-4">
          <button className="md:hidden text-slate-500 hover:text-primary">
            <span className="material-icons">menu</span>
          </button>
          <nav className="hidden sm:flex text-sm font-medium text-slate-500 items-center">
            {segments.map((segment, index) => (
              <span key={index} className="flex items-center">
                {index < segments.length - 1 ? (
                  <>
                    <span className="hover:text-slate-800 cursor-pointer">
                      {segment}
                    </span>
                    <span className="mx-2 text-slate-400">/</span>
                  </>
                ) : (
                  <span className="text-primary font-semibold">{segment}</span>
                )}
              </span>
            ))}
          </nav>
        </div>

        {/* Right: Notifications */}
        <div className="flex items-center gap-4">
          <button onClick={() => handleNotifButton()}  className=" relative p-2 text-slate-400 hover:text-primary hover:bg-primary/5 rounded-full transition-colors">
            <span className="material-icons">notifications_none</span>
            <span className="absolute top-2 right-2 w-2 h-2 bg-primary-accent rounded-full border-2 border-white"></span>
          </button>
        </div>
      </header>
      {notifModal ? <NotificationModal/> : ""}
    </section>
  );
};

export default Header;
