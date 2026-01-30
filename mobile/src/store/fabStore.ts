import { create } from "zustand";

interface FabState {
  trigger: number;
  fire: () => void;
}

export const useFabStore = create<FabState>((set) => ({
  trigger: 0,
  fire: () => set((s) => ({ trigger: s.trigger + 1 })),
}));
