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
    themeColor: "#1B4332",
    icon: "check_circle",
    subIcon: "verified",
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
    themeColor: "#D62828",
    icon: "cancel",
    subIcon: "report",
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
    themeColor: "#d69f40",
    icon: "edit_note",
    subIcon: "rate_review",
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

  useEffect(() => {
    if (isOpen) {
      setNotes("");
      setValidationError("");
    }
  }, [isOpen, action, post?.id]);

  if (!isOpen || !post) return null;

  const current = actionConfig[action];
  const authorName = getAuthorName(post);
  const needsNotes = current.requiresNotes;

  const handleConfirm = () => {
    if (needsNotes && !notes.trim()) {
      setValidationError("Revision notes are required.");
      return;
    }

    onConfirm(notes.trim());
  };

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        style={{ animation: "dashboardFadeUp 160ms ease-out both" }}
        onClick={isSubmitting ? undefined : onClose}
      />

      <div
        className="relative z-10 flex h-fit min-h-[300px] w-[340px] max-h-[90vh] max-w-[calc(100vw-48px)] shrink-0 flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        style={{ animation: "dashboardFadeUp 220ms ease-out both" }}
      >
        <div
          className="relative flex h-20 flex-shrink-0 items-center overflow-hidden px-8"
          style={{ backgroundColor: current.themeColor }}
        >
          <div className="absolute -right-6 -top-6 h-32 w-32 rounded-full bg-white/10 blur-2xl" />

          <div className="z-10 flex items-center gap-3 text-white">
            <h3 className="font-headline text-xl font-extrabold tracking-tight">
              {current.title}
            </h3>
          </div>
        </div>

        <div className="flex flex-col px-8 py-6">
          <div className="mb-6 space-y-2">
            <p className="font-headline text-md font-bold leading-tight text-slate-800">
              {current.prompt}
            </p>
            <p className="font-body text-xs leading-relaxed text-slate-500">
              {current.description}
            </p>
          </div>

          <div className="mb-5 flex items-center gap-4 rounded-lg border border-slate-100 bg-slate-50 p-4">
            <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-full border-2 border-white shadow-sm">
              <img
                src={
                  post.author?.profileImageUrl || getFallbackImage(authorName)
                }
                alt={authorName}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-body truncate text-sm font-bold text-slate-700">
                {post.title}
              </p>
              <p className="font-mono truncate text-[10px] text-slate-400">
                {post.post_type}
              </p>
              <p className="mt-1 truncate text-xs font-semibold text-slate-500">
                Posted by {authorName}
              </p>
            </div>
            <span
              className="material-symbols-outlined text-sm opacity-40"
              style={{ color: current.themeColor }}
            >
              {current.subIcon}
            </span>
          </div>

          {current.fieldLabel && (
            <label className="mb-4 block">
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
                className="min-h-24 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-400 disabled:cursor-not-allowed disabled:bg-slate-50"
              />
              {(validationError || error) && (
                <p className="mt-2 text-xs font-semibold text-red-600">
                  {validationError || error}
                </p>
              )}
            </label>
          )}

          {!current.fieldLabel && error && (
            <p className="mb-6 text-xs font-semibold text-red-600">{error}</p>
          )}

          <div className="mt-4 flex items-center justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-lg px-5 py-2.5 font-label text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400 transition-all hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSubmitting}
              className="cursor-pointer rounded-lg px-7 py-2.5 font-label text-[11px] font-bold uppercase tracking-[0.1em] text-white shadow-md transition-all hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-70"
              style={{ backgroundColor: current.themeColor }}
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
