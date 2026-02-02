import { create } from "zustand";

interface FabState {
  trigger: number;
  activeTab: string | null;
  fire: (tab: string) => void;
  reset: () => void;
}

export const useFabStore = create<FabState>((set) => ({
  trigger: 0,
  activeTab: null,
  fire: (tab: string) => set((s) => ({ trigger: s.trigger + 1, activeTab: tab })),
  reset: () => set({ activeTab: null }),
}));
