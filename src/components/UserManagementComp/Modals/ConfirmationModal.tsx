import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom";
import { SkeletonBlock } from "../../DashboardOverview/DashboardMotion";

interface UserData {
  name: string;
  id: string;
  image?: string;
}

type UserAction = "suspend" | "ban" | "unban";

interface ModalProps {
  isOpen: boolean;
  type: UserAction;
  user: UserData;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (userId: string) => void;
}

const modalConfig: Record<
  UserAction,
  {
    title: string;
    eyebrow: string;
    themeColor: string;
    toneBg: string;
    confirmText: string;
    prompt: string;
    description: string;
    impact: string;
  }
> = {
  unban: {
    title: "Unban User",
    eyebrow: "Restore access",
    themeColor: "#1B4332",
    toneBg: "#ecfdf5",
    confirmText: "Unban User",
    prompt: "Restore this user's platform access?",
    description:
      "The user will be able to sign in and use the platform again after this action.",
    impact: "Account status will return to active.",
  },
  suspend: {
    title: "Suspend User",
    eyebrow: "Temporary restriction",
    themeColor: "#d69f40",
    toneBg: "#fff7ed",
    confirmText: "Suspend User",
    prompt: "Temporarily restrict this user?",
    description:
      "The user will be prevented from accessing the platform while the suspension is active.",
    impact: "Use this for reviewable or temporary violations.",
  },
  ban: {
    title: "Ban User",
    eyebrow: "Permanent restriction",
    themeColor: "#D62828",
    toneBg: "#fef2f2",
    confirmText: "Ban User",
    prompt: "Permanently ban this user?",
    description:
      "The user will no longer be able to sign in. This should be used for severe or repeated violations.",
    impact: "This action has the highest moderation impact.",
  },
};

const getFallbackImage = (name: string) =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(
    name || "User",
  )}&background=8da399&color=fff`;

const ConfirmationModal: React.FC<ModalProps> = ({
  isOpen,
  type,
  user,
  isSubmitting = false,
  onClose,
  onConfirm,
}) => {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isLeaving, setIsLeaving] = useState(false);
  const [contentReady, setContentReady] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsLeaving(false);
      setContentReady(false);

      const readyTimer = window.setTimeout(() => setContentReady(true), 180);
      return () => window.clearTimeout(readyTimer);
    }

    if (!shouldRender) return;

    setIsLeaving(true);
    const closeTimer = window.setTimeout(() => {
      setShouldRender(false);
      setIsLeaving(false);
      setContentReady(false);
    }, 220);

    return () => window.clearTimeout(closeTimer);
  }, [isOpen, shouldRender]);

  if (!shouldRender) return null;

  const current = modalConfig[type];
  const showSkeleton = !contentReady;

  const handleClose = () => {
    if (isSubmitting) return;
    setIsLeaving(true);
    window.setTimeout(onClose, 180);
  };

  const handleConfirm = () => {
    if (isSubmitting || showSkeleton) return;
    onConfirm(user.id);
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
      <style>
        {`
          @keyframes userModalBackdropIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }

          @keyframes userModalBackdropOut {
            from { opacity: 1; }
            to { opacity: 0; }
          }

          @keyframes userModalIn {
            from {
              opacity: 0;
              transform: translateY(14px) scale(0.97);
            }
            to {
              opacity: 1;
              transform: translateY(0) scale(1);
            }
          }

          @keyframes userModalOut {
            from {
              opacity: 1;
              transform: translateY(0) scale(1);
            }
            to {
              opacity: 0;
              transform: translateY(10px) scale(0.98);
            }
          }
        `}
      </style>

      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={handleClose}
        style={{
          animation: isLeaving
            ? "userModalBackdropOut 180ms ease-in both"
            : "userModalBackdropIn 180ms ease-out both",
        }}
      />

      <div
        className="relative z-10 flex flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        style={{
          width: "min(420px, calc(100vw - 32px))",
          animation: isLeaving
            ? "userModalOut 200ms ease-in both"
            : "userModalIn 260ms cubic-bezier(0.16, 1, 0.3, 1) both",
        }}
      >
        <div
          className="relative flex min-h-20 items-center overflow-hidden px-8 py-5 text-white"
          style={{ backgroundColor: current.themeColor }}
        >
          <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute -bottom-10 left-8 h-24 w-24 rounded-full bg-white/10 blur-2xl" />
          <div className="relative min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-white/75">
              {current.eyebrow}
            </p>
            <h3 className="mt-1 text-xl font-extrabold tracking-tight">
              {current.title}
            </h3>
          </div>
        </div>

        <div className="px-8 py-9">
          {showSkeleton ? (
            <div className="space-y-8">
              <div className="space-y-4">
                <SkeletonBlock className="h-5 w-48" />
                <SkeletonBlock className="h-3 w-full" />
                <SkeletonBlock className="h-3 w-4/5" />
              </div>

              <div className="flex items-center gap-5 rounded-lg border border-slate-100 bg-slate-50 p-6">
                <SkeletonBlock className="h-10 w-10 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBlock className="h-4 w-36" />
                  <SkeletonBlock className="h-3 w-40" />
                </div>
              </div>

              <SkeletonBlock className="h-11 w-full" />
            </div>
          ) : (
            <>
              <div className="space-y-4">
                <p className="text-base font-bold leading-tight text-slate-900">
                  {current.prompt}
                </p>
                <p className="text-sm leading-6 text-slate-500">
                  {current.description}
                </p>
              </div>

              <div
                className="mt-7 rounded-lg border border-slate-100 p-6"
                style={{ backgroundColor: current.toneBg }}
              >
                <div className="flex items-center gap-5">
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border-2 border-white shadow-sm">
                    <img
                      src={user.image || getFallbackImage(user.name)}
                      alt={user.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-800">
                      {user.name}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                      ID: {user.id}
                    </p>
                  </div>
                </div>

                <p
                  className="mt-6 rounded-md bg-white/70 px-4 py-3 text-xs font-semibold leading-5"
                  style={{ color: current.themeColor }}
                >
                  {current.impact}
                </p>
              </div>

              <div className="mt-10 flex items-center justify-end gap-4">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isSubmitting}
                  className="rounded-md px-5 py-2.5 text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400 transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={isSubmitting}
                  className="rounded-md px-7 py-2.5 text-[11px] font-bold uppercase tracking-[0.1em] text-white shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-70"
                  style={{ backgroundColor: current.themeColor }}
                >
                  {isSubmitting ? "Processing..." : current.confirmText}
                </button>
              </div>
            </>
          )}
        </div>

        <div
          className="h-1 opacity-30"
          style={{ backgroundColor: current.themeColor }}
        />
      </div>
    </div>,
    document.getElementById("portal")!,
  );
};

export default ConfirmationModal;
