import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom";
import { type ModerationAction, type Post } from "./PostCards";

interface ContentModerationActionModalProps {
  isOpen: boolean;
  action: ModerationAction;
  post: Post | null;
  isSubmitting: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (notes: string) => void;
}

const actionConfig = {
  approve: {
    title: "Approve Content?",
    confirmText: "Approve",
    confirmClassName: "bg-primary hover:bg-[#153729]",
    description:
      "This content will be approved and removed from the moderation queue.",
    prompt: "Are you sure you want to approve this submission?",
    fieldLabel: "",
    fieldPlaceholder: "",
    requiresNotes: false,
  },
  reject: {
    title: "Reject Content?",
    confirmText: "Reject",
    confirmClassName: "bg-red-600 hover:bg-red-700",
    description:
      "This content will be rejected. You can add a reason for the author.",
    prompt: "Are you sure you want to reject this submission?",
    fieldLabel: "Rejection reason (optional)",
    fieldPlaceholder: "Explain why this content is being rejected...",
    requiresNotes: false,
  },
  revision: {
    title: "Request Revision?",
    confirmText: "Send Revision",
    confirmClassName: "bg-[#B7791F] hover:bg-[#975F18]",
    description:
      "This content will be sent back to the author with revision notes.",
    prompt: "What should the author revise before this can be approved?",
    fieldLabel: "Revision notes",
    fieldPlaceholder: "List the changes needed from the author...",
    requiresNotes: true,
  },
};

const getAuthorName = (post: Post) =>
  post.author?.displayName || post.author?.email || "Unknown user";

const getFallbackImage = (name: string) =>
  `https://ui-avatars.com/api/?name=${encodeURIComponent(
    name,
  )}&background=8da399&color=fff`;

const ContentModerationActionModal: React.FC<
  ContentModerationActionModalProps
> = ({ isOpen, action, post, isSubmitting, error, onClose, onConfirm }) => {
  const [notes, setNotes] = useState("");
  const [validationError, setValidationError] = useState("");
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isLeaving, setIsLeaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsLeaving(false);
      setNotes("");
      setValidationError("");
      return;
    }

    if (!shouldRender) return;

    setIsLeaving(true);
    const closeTimer = window.setTimeout(() => {
      setShouldRender(false);
      setIsLeaving(false);
    }, 220);

    return () => window.clearTimeout(closeTimer);
  }, [isOpen, action, post?.id, shouldRender]);

  if (!shouldRender || !post) return null;

  const current = actionConfig[action];
  const authorName = getAuthorName(post);
  const needsNotes = current.requiresNotes;

  const handleClose = () => {
    if (isSubmitting) return;
    setIsLeaving(true);
    window.setTimeout(onClose, 180);
  };

  const handleConfirm = () => {
    if (needsNotes && !notes.trim()) {
      setValidationError("Revision notes are required.");
      return;
    }

    onConfirm(notes.trim());
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
      <style>
        {`
          @keyframes contentActionBackdropIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }

          @keyframes contentActionBackdropOut {
            from { opacity: 1; }
            to { opacity: 0; }
          }

          @keyframes contentActionModalIn {
            from {
              opacity: 0;
              transform: translateY(14px) scale(0.97);
            }
            to {
              opacity: 1;
              transform: translateY(0) scale(1);
            }
          }

          @keyframes contentActionModalOut {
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
            ? "contentActionBackdropOut 180ms ease-in both"
            : "contentActionBackdropIn 180ms ease-out both",
        }}
      />

      <div
        className="relative z-10 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        style={{
          width: "min(420px, calc(100vw - 32px))",
          animation: isLeaving
            ? "contentActionModalOut 200ms ease-in both"
            : "contentActionModalIn 260ms cubic-bezier(0.16, 1, 0.3, 1) both",
        }}
      >
        <div className="border-b border-slate-100 px-6 py-5">
          <h3 className="text-lg font-bold text-slate-900">{current.title}</h3>
          <p className="mt-1 text-sm leading-5 text-slate-500">
            {current.description}
          </p>
        </div>

        <div className="px-6 py-5">
          <p className="mb-4 text-sm font-semibold leading-5 text-slate-800">
            {current.prompt}
          </p>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-white">
                <img
                  src={
                    post.author?.profileImageUrl || getFallbackImage(authorName)
                  }
                  alt={authorName}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-slate-800">
                  {post.title}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] uppercase text-slate-500">
                  {post.post_type}
                </p>
                <p className="mt-0.5 truncate text-xs font-semibold text-slate-500">
                  Posted by {authorName}
                </p>
              </div>
            </div>
          </div>

          {current.fieldLabel && (
            <label className="mt-5 block">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.1em] text-slate-500">
                {current.fieldLabel}
              </span>
              <textarea
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value);
                  setValidationError("");
                }}
                disabled={isSubmitting}
                placeholder={current.fieldPlaceholder}
                className="min-h-24 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none transition-colors placeholder:text-slate-400 focus:border-primary/50 disabled:cursor-not-allowed disabled:bg-slate-50"
              />
              {(validationError || error) && (
                <p className="mt-2 text-xs font-semibold text-red-600">
                  {validationError || error}
                </p>
              )}
            </label>
          )}

          {!current.fieldLabel && error && (
            <p className="mt-4 text-xs font-semibold text-red-600">{error}</p>
          )}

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

export default ContentModerationActionModal;
