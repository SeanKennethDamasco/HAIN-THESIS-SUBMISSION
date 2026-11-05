import React, { useEffect, useMemo } from "react";
import { create } from "zustand";
import LoadingModal from "./LoadingModal";
import { FeedRefreshOverlayLoader, MealPlanLoader, MealSuggestionsLoader } from "./HainLoaders";

/**
 * App-wide loading overlay (dimmed + blurred screen, loader centred, no
 * card), drawn at the app root so it also covers the tab bar. Mounted once
 * in App.tsx; screens switch it on with the hook:
 *
 *   useAppLoading("mealSuggestions", isLoadingSuggestions && isFocused);
 *   useAppLoading("mealPlan", isGenerating && isFocused);
 *   useAppLoading("feedRefresh", isRefreshing && isFocused);
 */
export type AppLoadingKind = "mealSuggestions" | "mealPlan" | "feedRefresh";

const CONTENT: Record<AppLoadingKind, { label: string; render: () => React.ReactNode }> = {
  mealSuggestions: { label: "Finding meals from your pantry", render: () => <MealSuggestionsLoader /> },
  mealPlan: { label: "Ino is cooking up your plan", render: () => <MealPlanLoader /> },
  feedRefresh: { label: "Refreshing your feed", render: () => <FeedRefreshOverlayLoader /> },
};

// `kind` is kept after hiding so the loader stays put while it fades out.
// `session` goes up each time it opens, so the loader remounts and its
// captions start again from step one.
const useAppLoadingStore = create<{ visible: boolean; kind: AppLoadingKind; session: number }>(() => ({
  visible: false,
  kind: "mealSuggestions",
  session: 0,
}));

function show(kind: AppLoadingKind) {
  useAppLoadingStore.setState((s) => ({
    visible: true,
    kind,
    session: !s.visible || s.kind !== kind ? s.session + 1 : s.session,
  }));
}

// Only hide if this kind is the one showing (another screen may own it).
function hide(kind: AppLoadingKind) {
  const s = useAppLoadingStore.getState();
  if (s.visible && s.kind === kind) useAppLoadingStore.setState({ visible: false });
}

export function useAppLoading(kind: AppLoadingKind, visible: boolean) {
  useEffect(() => {
    if (visible) show(kind);
    else hide(kind);
  }, [kind, visible]);
  // Never leave it stuck on screen if the caller unmounts mid-load.
  useEffect(() => () => hide(kind), [kind]);
}

export default function AppLoadingHost() {
  const { visible, kind, session } = useAppLoadingStore();
  const content = CONTENT[kind];
  // Same element across re-renders (e.g. while fading out), so the running
  // loader isn't re-rendered mid-animation.
  const loader = useMemo(
    () => <React.Fragment key={`${kind}-${session}`}>{CONTENT[kind].render()}</React.Fragment>,
    [kind, session],
  );
  return (
    <LoadingModal visible={visible} label={content.label}>
      {loader}
    </LoadingModal>
  );
}
