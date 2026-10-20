import ApiClient from "./client";
import { offlineRead, offlineWrite } from "../utils/offlineSync";

export interface GroceryItem {
  grocery_item_id: string;
  ingredient_name: string;
  category:        string | null;
  quantity:        string | null;
  unit:            string | null;
  estimated_cost:  number | null;
  is_purchased:    boolean;
  notes:           string | null;
  priority:        number | null;
  created_at:      string;
}

export interface AddGroceryItemData {
  name:      string;
  category?: string;
  quantity?: string;
  unit?:     string;
  notes?:    string;
}

export interface UpdateGroceryItemData {
  /** Renames the item (fixing a typo). */
  name?:     string;
  quantity?: string;
  unit?:     string;
  notes?:    string;
}

// Reads and writes work offline too (see utils/offlineSync).
export const groceryApi = {
  getGroceryItems: async (): Promise<GroceryItem[]> =>
    offlineRead("grocery", async () => (await ApiClient.get<GroceryItem[]>("/grocery")).data),

  addGroceryItem: async (data: AddGroceryItemData): Promise<GroceryItem> =>
    offlineWrite({
      entity: "grocery",
      kind: "create",
      body: data as Record<string, any>,
      online: async (clientKey) =>
        (await ApiClient.post<GroceryItem>("/grocery", data, {
          headers: clientKey ? { "Idempotency-Key": clientKey } : undefined,
        })).data,
    }),

  deleteGroceryItem: async (id: string): Promise<void> => {
    await offlineWrite({
      entity: "grocery",
      kind: "delete",
      targetId: id,
      online: async () => {
        await ApiClient.delete(`/grocery/${id}`);
      },
    });
  },

  updateGroceryItem: async (id: string, data: UpdateGroceryItemData): Promise<GroceryItem> =>
    offlineWrite({
      entity: "grocery",
      kind: "update",
      targetId: id,
      body: data as Record<string, any>,
      online: async () => (await ApiClient.patch<GroceryItem>(`/grocery/${id}`, data)).data,
    }),

  markAsPurchased: async (id: string): Promise<void> => {
    await offlineWrite({
      entity: "grocery",
      kind: "purchase",
      targetId: id,
      online: async () => {
        await ApiClient.patch(`/grocery/${id}/purchase`, {});
      },
    });
  },
};

export default groceryApi;
