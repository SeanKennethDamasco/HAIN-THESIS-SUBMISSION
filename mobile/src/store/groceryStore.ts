import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { groceryApi } from "../api/groceryApi";
import { userStorageKey } from "../utils/userStorageKey";

// Folders live on the phone, one list per account. The old shared key is
// read once per account and only the folders holding that account's items
// are taken (see loadFolders).
const LEGACY_FOLDERS_KEY = "@hain_grocery_folders";
const foldersKey = () => userStorageKey(LEGACY_FOLDERS_KEY);

// ─── Exported Types ───────────────────────────────────────────────────────────

export type GroceryFolder = {
  id: string;
  name: string;
  itemCount: number;
  category: string;
  icon: string; // matches MaterialCommunityIcons name string
  imageUrl?: string; // optional meal image URL
  recipeId?: string; // optional recipe ID for meal folders
  /** How the folder was made — drives the Grocery tab's folder-type filter. */
  source?: "recipe" | "manual";
};

/**
 * True when the folder was generated from a recipe/meal ("Add All to
 * Grocery"). Folders saved before `source` existed fall back to the recipe
 * link / "Meals & Recipe" category those flows always set.
 */
export const isRecipeFolder = (folder: GroceryFolder): boolean =>
  folder.source
    ? folder.source === "recipe"
    : !!folder.recipeId || folder.category === "Meals & Recipe";

export type GroceryMeta = {
  folderId: string;
  category: string;
};

// ─── Shared Safe Parser ───────────────────────────────────────────────────────
// Use this everywhere instead of raw JSON.parse on notes.
// Returns safe defaults if notes is null, undefined, or malformed JSON.

export const parseGroceryMeta = (notes: string | null | undefined): GroceryMeta => {
  try {
    if (!notes) return { folderId: "", category: "" };
    const parsed = JSON.parse(notes);
    return {
      folderId: typeof parsed?.folderId === "string" ? parsed.folderId : "",
      category: typeof parsed?.category === "string" ? parsed.category : "",
    };
  } catch {
    return { folderId: "", category: "" };
  }
};

// ─── Store Interface ──────────────────────────────────────────────────────────

interface GroceryState {
  folders: GroceryFolder[];
  isLoadingFolders: boolean;

  /** Load persisted folders from AsyncStorage into state. */
  loadFolders: () => Promise<void>;

  /** Forget the signed-out account's folders (logout). */
  reset: () => void;

  /** Persist a new folder to AsyncStorage and add to state. */
  createFolder: (folder: Omit<GroceryFolder, "itemCount">) => Promise<void>;

  /** Remove a folder from state and AsyncStorage. */
  deleteFolder: (id: string) => Promise<void>;

  /** Update a single folder's itemCount in state and AsyncStorage. */
  updateFolderItemCount: (folderId: string, count: number) => void;

  /** Rename a folder in state and AsyncStorage. */
  renameFolder: (folderId: string, newName: string) => Promise<void>;

  /**
   * Fetch all grocery items from the backend and recalculate itemCount
   * for every folder by matching notes.folderId.
   * Called by PantryTabScreen on mount and when switching to shoplist tab.
   */
  syncFolderCounts: () => Promise<void>;
}

// ─── Store ────────────────────────────────────────────────────────────────────

export const useGroceryStore = create<GroceryState>((set, get) => ({
  folders: [],
  isLoadingFolders: false,

  loadFolders: async () => {
    set({ isLoadingFolders: true });
    try {
      const key = foldersKey();
      const raw = await AsyncStorage.getItem(key);
      let folders: GroceryFolder[] = raw ? JSON.parse(raw) : [];
      if (!raw && key !== LEGACY_FOLDERS_KEY) {
        // Before folders were per account: keep only the old folders that
        // hold this account's grocery items.
        const legacyRaw = await AsyncStorage.getItem(LEGACY_FOLDERS_KEY);
        const legacy: GroceryFolder[] = legacyRaw ? JSON.parse(legacyRaw) : [];
        if (legacy.length) {
          const items = await groceryApi.getGroceryItems().catch(() => []);
          const mine = new Set(items.map((item) => parseGroceryMeta(item.notes).folderId));
          folders = legacy.filter((f) => mine.has(f.id));
        }
        await AsyncStorage.setItem(key, JSON.stringify(folders));
      }
      set({ folders, isLoadingFolders: false });
    } catch {
      set({ folders: [], isLoadingFolders: false });
    }
  },

  reset: () => set({ folders: [], isLoadingFolders: false }),

  createFolder: async (folderData) => {
    const newFolder: GroceryFolder = { ...folderData, itemCount: 0 };
    const updated = [...get().folders, newFolder];
    set({ folders: updated });
    try {
      await AsyncStorage.setItem(foldersKey(), JSON.stringify(updated));
    } catch {
      // state is updated; storage failure is non-critical
    }
  },

  deleteFolder: async (id) => {
    const updated = get().folders.filter((f) => f.id !== id);
    set({ folders: updated });
    try {
      await AsyncStorage.setItem(foldersKey(), JSON.stringify(updated));
    } catch {}
  },

  updateFolderItemCount: (folderId, count) => {
    const updated = get().folders.map((f) =>
      f.id === folderId ? { ...f, itemCount: count } : f,
    );
    set({ folders: updated });
    AsyncStorage.setItem(foldersKey(), JSON.stringify(updated)).catch(() => {});
  },

  renameFolder: async (folderId, newName) => {
    const updated = get().folders.map((f) =>
      f.id === folderId ? { ...f, name: newName } : f,
    );
    set({ folders: updated });
    try {
      await AsyncStorage.setItem(foldersKey(), JSON.stringify(updated));
    } catch {}
  },

  syncFolderCounts: async () => {
    const { folders } = get();
    if (folders.length === 0) return;
    try {
      const apiItems = await groceryApi.getGroceryItems();
      const updated = folders.map((folder) => ({
        ...folder,
        itemCount: apiItems.filter(
          (item) => parseGroceryMeta(item.notes).folderId === folder.id,
        ).length,
      }));
      set({ folders: updated });
      await AsyncStorage.setItem(foldersKey(), JSON.stringify(updated));
    } catch {
      // counts stay stale on network error — non-critical
    }
  },
}));
