import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";

interface UserData {
  name: string;
  id: string;
  image?: string;
}

type UserAction = "suspend" | "ban" | "unban" | "unsuspend";
export interface ModerationDecision {
  reason: string;
  durationDays?: number;
}

interface ModalProps {
  isOpen: boolean;
  type: UserAction;
  user: UserData;
  isSubmitting?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (userId: string, decision: ModerationDecision) => void;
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
    message: "This blocks the user's account for the selected duration. Existing sessions may remain active until Mobile authentication checks account status.",
    confirmText: "Suspend User",
    confirmClassName: "bg-amber-500 hover:bg-amber-600",
  },
  ban: {
    title: "Ban User",
    message: "This permanently blocks the user's account until an authorized administrator unbans them.",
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
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const submittingRef = useRef(isSubmitting);
  useEffect(() => { onCloseRef.current = onClose; submittingRef.current = isSubmitting; }, [onClose, isSubmitting]);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isLeaving, setIsLeaving] = useState(false);
  const [reason, setReason] = useState("");
  const [durationDays, setDurationDays] = useState("7");

  useEffect(() => {
    if (isOpen) {
      setReason("");
      setDurationDays("7");
    }
  }, [isOpen, type, user.id]);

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
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    reasonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!submittingRef.current) onCloseRef.current();
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('textarea:not(:disabled), select:not(:disabled), button:not(:disabled)') ?? []);
      if (focusable.length === 0) { event.preventDefault(); dialogRef.current?.focus(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const previous = previousFocusRef.current;
      if (previous?.isConnected) previous.focus();
      else {
        const fallback = document.querySelector<HTMLElement>("main");
        if (fallback) { fallback.tabIndex = -1; fallback.focus(); }
      }
    };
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
    const trimmedReason = reason.trim();
    const days = Number(durationDays);
    if (isSubmitting || trimmedReason.length < 10 || trimmedReason.length > 2000 || (type === "suspend" && (!Number.isInteger(days) || days < 1 || days > 90))) return;
    onConfirm(user.id, { reason: trimmedReason, ...(type === "suspend" ? { durationDays: days } : {}) });
  };
  const trimmedReason = reason.trim();
  const invalidReason = trimmedReason.length < 10 || trimmedReason.length > 2000;
  const invalidDuration = type === "suspend" && (!Number.isInteger(Number(durationDays)) || Number(durationDays) < 1 || Number(durationDays) > 90);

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
            <p id="user-moderation-description" className="mt-1 text-sm leading-5 text-slate-600">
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

          <div className="mt-5 space-y-3">
            <div>
              <label htmlFor="user-moderation-reason" className="block text-sm font-semibold text-slate-800">Reason (required)</label>
              <textarea
                ref={reasonRef}
                id="user-moderation-reason"
                aria-describedby="user-moderation-reason-help"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={2000}
                rows={3}
                disabled={isSubmitting}
                className="mt-1 w-full resize-y rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-100"
              />
              <p id="user-moderation-reason-help" className="mt-1 text-xs text-slate-500">Enter 10–2000 characters. This reason is recorded in the moderation audit log.</p>
              {invalidReason && <p role="alert" className="mt-1 text-xs text-red-700">Enter a reason between 10 and 2000 characters.</p>}
            </div>
            {type === "suspend" && (
              <div>
                <label htmlFor="user-suspension-duration" className="block text-sm font-semibold text-slate-800">Suspension duration (required)</label>
                <select id="user-suspension-duration" value={durationDays} onChange={(event) => setDurationDays(event.target.value)} disabled={isSubmitting} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:bg-slate-100">
                  {[1, 3, 7, 30, 90].map((days) => <option key={days} value={days}>{days} day{days === 1 ? "" : "s"}</option>)}
                </select>
              </div>
            )}
          </div>
          {error && <p role="alert" aria-live="assertive" className="mt-4 text-sm text-red-700">{error}</p>}
          <div className="mt-6 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-md border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSubmitting || invalidReason || invalidDuration}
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
