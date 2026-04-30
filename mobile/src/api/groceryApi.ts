import ApiClient from "./client";

export interface GroceryItem {
  grocery_item_id: string;
  ingredient_name: string;
  category:        string | null;
  quantity:        string | null;
  unit:            string | null;
  estimated_cost:  number | null;
  is_purchased:    boolean;
  notes:           string | null;
  priority:        string | null;
  created_at:      string;
}

export interface AddGroceryItemData {
  name:           string;
  quantity?:      string;
  unit?:          string;
  estimated_cost?: number;
  notes?:         string;
  priority?:      "low" | "normal" | "high";
}

export const groceryApi = {
  getGroceryItems: async (): Promise<GroceryItem[]> => {
    const response = await ApiClient.get<GroceryItem[]>("/grocery");
    return response.data;
  },

  addGroceryItem: async (data: AddGroceryItemData): Promise<GroceryItem> => {
    const response = await ApiClient.post<GroceryItem>("/grocery", data);
    return response.data;
  },

  deleteGroceryItem: async (id: string): Promise<void> => {
    await ApiClient.delete(`/grocery/${id}`);
  },

  markAsPurchased: async (id: string, actual_cost?: number): Promise<void> => {
    await ApiClient.patch(`/grocery/${id}/purchase`, { actual_cost });
  },
};

export default groceryApi;
