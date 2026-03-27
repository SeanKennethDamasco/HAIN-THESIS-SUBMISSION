import React from "react";
import ReactDOM from "react-dom";

interface UserData {
  name: string;
  id: string;
  image?: string;
}

interface ModalProps {
  isOpen: boolean;
  type: "suspend" | "ban" | "unban";
  user: UserData;
  onClose: () => void;
  onConfirm: (userId: string) => void;
}

const ConfirmationModal: React.FC<ModalProps> = ({
  isOpen,
  type,
  user,
  onClose,
  onConfirm,
}) => {
  if (!isOpen) return null;

  const modalConfig = {
    unban: {
      title: "Unban User?",
      icon: "person_check",
      themeColor: "#1B4332", // Solid Green
      confirmText: "Unban",
      subIcon: "verified_user",
      description:
        "This action will restore the user's access to the platform. Their data may also be restored.",
    },
    suspend: {
      title: "Suspend User?",
      icon: "person_off",
      themeColor: "#f59e0b", // Solid Amber
      confirmText: "Suspend",
      subIcon: "verified_user",
      description:
        "This action will temporarily prevent the user from logging in and accessing the platform.",
    },
    ban: {
      title: "Ban User?",
      icon: "person_off",
      themeColor: "#E14B38",
      confirmText: "Ban User",
      subIcon: "warning",
      description:
        "This action will permanently prevent the user from logging in. All their data may be permanently deleted.",
    },
  };

  const current = modalConfig[type];

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />

      <div className="relative bg-white w-[90%] sm:w-[440px] rounded-xl shadow-2xl overflow-hidden z-10 animate-in zoom-in-95 duration-200 flex flex-col">
        <div
          className="h-20 flex items-center px-8 relative overflow-hidden flex-shrink-0"
          style={{ backgroundColor: current.themeColor }}
        >
          <div className="absolute -right-6 -top-6 w-32 h-32 bg-white/10 rounded-full blur-2xl" />

          <div className="z-10 flex items-center gap-4 text-white">
            <div className="w-10 h-10 rounded-lg bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/30">
              <span
                className="material-symbols-outlined text-xl"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                {current.icon}
              </span>
            </div>
            <h3 className="text-xl font-extrabold tracking-tight font-headline">
              {current.title}
            </h3>
          </div>
        </div>

        <div className="px-8 pt-8 pb-10 flex flex-col">
          <div className="space-y-2 mb-6">
            <p className="text-md font-bold text-slate-800 font-headline leading-tight">
              Are you sure you want to {type} this user?
            </p>
            <p className="text-slate-500 text-xs leading-relaxed font-body">
              {current.description}
            </p>
          </div>

          <div className="bg-slate-50 p-4 rounded-lg flex items-center gap-4 border border-slate-100 mb-10">
            <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-white shadow-sm flex-shrink-0">
              <img
                src={
                  user.image ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=8da399&color=fff`
                }
                alt={user.name}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-slate-700 truncate font-body">
                {user.name}
              </p>
              <p className="text-[10px] text-slate-400 truncate font-mono">
                ID: {user.id}
              </p>
            </div>
            <span
              className="material-symbols-outlined text-sm opacity-40"
              style={{ color: current.themeColor }}
            >
              {current.subIcon}
            </span>
          </div>

          <div className="flex items-center justify-end gap-3 mt-auto mb-4 pt-4">
            <button
              onClick={onClose}
              className="px-5 py-2.5 rounded-lg font-bold text-slate-400 hover:bg-slate-100 transition-all text-[11px] uppercase tracking-[0.1em] cursor-pointer font-label"
            >
              Cancel
            </button>
            <button
              onClick={() => onConfirm(user.id)}
              className="text-white px-7 py-2.5 rounded-lg font-bold hover:brightness-110 active:scale-95 transition-all text-[11px] uppercase tracking-[0.1em] shadow-md cursor-pointer font-label"
              style={{ backgroundColor: current.themeColor }}
            >
              {current.confirmText}
            </button>
          </div>
        </div>

        <div
          className="h-1 opacity-20 flex-shrink-0"
          style={{ backgroundColor: current.themeColor }}
        />
      </div>
    </div>,
    document.getElementById("portal")!,
  );
};

export default ConfirmationModal;
