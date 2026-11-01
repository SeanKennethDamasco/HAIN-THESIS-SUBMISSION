import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";

interface UserData {
  name: string;
  id: string;
  image?: string;
}

type UserAction = "suspend" | "ban" | "unban" | "unsuspend";

interface ModalProps {
  isOpen: boolean;
  type: UserAction;
  user: UserData;
  isSubmitting?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (userId: string) => void;
}

const modalConfig: Record<
  UserAction,
  {
    title: string;
    message: string;
    confirmText: string;
    confirmClassName: string;
  }
> = {
  unsuspend: {
    title: "Unsuspend User",
    message: "This will restore the user's access to the platform.",
    confirmText: "Unsuspend User",
    confirmClassName: "bg-slate-800 hover:bg-slate-700",
  },
  unban: {
    title: "Unban User",
    message: "This will restore the user's access to the platform.",
    confirmText: "Unban User",
    confirmClassName: "bg-slate-800 hover:bg-slate-700",
  },
  suspend: {
    title: "Suspend User",
    message: "This will temporarily restrict the user's access.",
    confirmText: "Suspend User",
    confirmClassName: "bg-amber-500 hover:bg-amber-600",
  },
  ban: {
    title: "Ban User",
    message: "This will block the user from accessing the platform.",
    confirmText: "Ban User",
    confirmClassName: "bg-red-600 hover:bg-red-700",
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
  error,
  onClose,
  onConfirm,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const submittingRef = useRef(isSubmitting);
  useEffect(() => { onCloseRef.current = onClose; submittingRef.current = isSubmitting; }, [onClose, isSubmitting]);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isLeaving, setIsLeaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsLeaving(false);
      return;
    }

    if (!shouldRender) return;

    setIsLeaving(true);
    const closeTimer = window.setTimeout(() => {
      setShouldRender(false);
      setIsLeaving(false);
    }, 220);

    return () => window.clearTimeout(closeTimer);
  }, [isOpen, shouldRender]);

  useEffect(() => {
    if (!isOpen || !shouldRender) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!submittingRef.current) onCloseRef.current();
      }
      if (event.key !== "Tab") return;
      const buttons = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
      if (buttons.length === 0) { event.preventDefault(); dialogRef.current?.focus(); return; }
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); if (previous?.isConnected) previous.focus(); };
  }, [isOpen, shouldRender]);

  useEffect(() => {
    if (isOpen && isSubmitting) dialogRef.current?.focus();
  }, [isOpen, isSubmitting]);

  if (!shouldRender) return null;

  const current = modalConfig[type];

  const handleClose = () => {
    if (isSubmitting) return;
    onClose();
  };

  const handleConfirm = () => {
    if (isSubmitting) return;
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
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-moderation-title"
        aria-describedby="user-moderation-description"
        className="relative z-10 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        style={{
          width: "min(420px, calc(100vw - 32px))",
          animation: isLeaving
            ? "userModalOut 200ms ease-in both"
            : "userModalIn 260ms cubic-bezier(0.16, 1, 0.3, 1) both",
        }}
      >
        <div className="border-b border-slate-100 px-6 py-5">
          <div className="min-w-0">
            <h3 id="user-moderation-title" className="text-lg font-bold text-slate-900">{current.title}</h3>
            <p id="user-moderation-description" className="mt-1 text-sm leading-5 text-slate-500">
              {current.message}
            </p>
          </div>
        </div>

        <div className="px-6 py-5">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-white">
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
          </div>

          {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              ref={cancelRef}
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-md border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSubmitting}
              className={`rounded-md px-4 py-2 text-xs font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-70 ${current.confirmClassName}`}
            >
              {isSubmitting ? "Processing..." : current.confirmText}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.getElementById("portal")!,
  );
};

export default ConfirmationModal;
