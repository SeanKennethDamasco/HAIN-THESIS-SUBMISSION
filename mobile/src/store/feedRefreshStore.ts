import { create } from "zustand";

interface FeedRefreshState {
  trigger: number;
  fire: () => void;
}

/**
 * Fired by CustomTabBar when the Feed tab icon is re-tapped while already
 * on Feed (which doesn't produce a navigation `focus` event, so there'd
 * otherwise be no signal to react to). Switching to Feed from another tab
 * doesn't fire it. FeedScreen watches `trigger` and reloads whenever it
 * changes.
 */
export const useFeedRefreshStore = create<FeedRefreshState>((set) => ({
  trigger: 0,
  fire: () => set((s) => ({ trigger: s.trigger + 1 })),
}));
