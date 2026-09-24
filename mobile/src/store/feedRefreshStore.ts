import { create } from "zustand";

interface FeedRefreshState {
  trigger: number;
  fire: () => void;
}

/**
 * Fired by CustomTabBar every time the Feed tab icon is pressed — whether
 * that's switching to it from another tab, or re-tapping it while already
 * on Feed (which doesn't produce a navigation `focus` event, so there'd
 * otherwise be no signal to react to). FeedScreen watches `trigger` and
 * reloads whenever it changes.
 */
export const useFeedRefreshStore = create<FeedRefreshState>((set) => ({
  trigger: 0,
  fire: () => set((s) => ({ trigger: s.trigger + 1 })),
}));
