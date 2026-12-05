import { create } from "zustand";
import type { GroceryFolder } from "./groceryStore";

type PickerRequest = {
  itemName: string;
  resolve: (folder: GroceryFolder | null) => void;
};

interface GroceryPickerState {
  request: PickerRequest | null;
  close: (folder: GroceryFolder | null) => void;
}

/**
 * Backs <GroceryFolderPickerHost /> (mounted once in App.tsx). Screens call
 * pickGroceryFolder() and get back the folder the user chose or created, or
 * null when they cancelled.
 */
export const useGroceryPickerStore = create<GroceryPickerState>((set, get) => ({
  request: null,
  close: (folder) => {
    const req = get().request;
    set({ request: null });
    req?.resolve(folder);
  },
}));

export function pickGroceryFolder(itemName: string): Promise<GroceryFolder | null> {
  // A second request replaces (and cancels) one still open.
  useGroceryPickerStore.getState().request?.resolve(null);
  return new Promise((resolve) => {
    useGroceryPickerStore.setState({ request: { itemName, resolve } });
  });
}
