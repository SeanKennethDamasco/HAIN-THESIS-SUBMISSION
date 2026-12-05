import { create } from "zustand";
import type { AlertButton } from "react-native";

/**
 * HAIN's replacement for React Native's `Alert.alert` — same call signature,
 * rendered in the HAIN theme by <HainAlertHost /> (mounted once in App.tsx).
 *
 *   hainAlert("Saved", "Your recipe was saved.");
 *   hainAlert("Delete Folder", "Are you sure?", [
 *     { text: "Cancel", style: "cancel" },
 *     { text: "Delete", style: "destructive", onPress: remove },
 *   ]);
 *
 * Optional 4th argument adds HAIN-only extras (variant, icon, image) on top
 * of React Native's `cancelable` / `onDismiss`. When no variant is given it's
 * inferred from the title and buttons, so existing calls look right as-is.
 */

export type HainAlertVariant = "info" | "success" | "error" | "warning" | "danger" | "confirm";

export type HainAlertButton = AlertButton;

export interface HainAlertOptions {
  /** Tap outside / Android back closes it (default: true when there's a cancel button or ≤1 button). */
  cancelable?: boolean;
  onDismiss?: () => void;
  variant?: HainAlertVariant;
  /** Ionicons name to override the variant icon. */
  icon?: string;
  /** Round image shown instead of the icon (e.g. a user or recipe photo). */
  imageUrl?: string;
}

export interface HainAlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons: HainAlertButton[];
  options: HainAlertOptions & { variant: HainAlertVariant };
}

interface HainAlertState {
  queue: HainAlertRequest[];
  push: (request: HainAlertRequest) => void;
  /** Removes the alert currently on screen and shows the next one, if any. */
  shift: () => void;
}

export const useHainAlertStore = create<HainAlertState>((set) => ({
  queue: [],
  push: (request) => set((s) => ({ queue: [...s.queue, request] })),
  shift: () => set((s) => ({ queue: s.queue.slice(1) })),
}));

let nextId = 1;

const has = (text: string, words: RegExp) => words.test(text.toLowerCase());

function inferVariant(title: string, buttons: HainAlertButton[]): HainAlertVariant {
  if (buttons.some((b) => b.style === "destructive")) return "danger";
  const t = title ?? "";
  if (has(t, /\b(error|failed|fail|couldn'?t|cannot|can'?t|unable|invalid|not found|denied|expired|limit reached)\b/)) return "error";
  if (has(t, /\b(success|saved|added|done|updated|sent|verified|welcome|copied|reported|shared|created|deleted|removed|complete|completed|thank)\b/)) return "success";
  if (has(t, /\b(warning|allergen|disliked|required|missing|limit|age requirement|connection|offline|permission|check|already|inappropriate)\b/)) return "warning";
  if (buttons.length > 1) return "confirm";
  return "info";
}

export function hainAlert(
  title: string,
  message?: string,
  buttons?: HainAlertButton[],
  options?: HainAlertOptions,
): void {
  const resolvedButtons = buttons && buttons.length > 0 ? buttons : [{ text: "OK" }];
  const variant = options?.variant ?? inferVariant(title, resolvedButtons);
  const hasCancel = resolvedButtons.some((b) => b.style === "cancel");
  useHainAlertStore.getState().push({
    id: nextId++,
    title,
    message,
    buttons: resolvedButtons,
    options: {
      ...options,
      variant,
      cancelable: options?.cancelable ?? (hasCancel || resolvedButtons.length <= 1),
    },
  });
}

/** Promise form for confirm flows: resolves true for the confirm button, false otherwise. */
export function hainConfirm(
  title: string,
  message?: string,
  {
    confirmText = "Confirm",
    cancelText = "Cancel",
    destructive = false,
    ...options
  }: HainAlertOptions & { confirmText?: string; cancelText?: string; destructive?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    hainAlert(
      title,
      message,
      [
        { text: cancelText, style: "cancel", onPress: () => resolve(false) },
        { text: confirmText, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
      ],
      { ...options, onDismiss: () => { options.onDismiss?.(); resolve(false); } },
    );
  });
}
