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
  quantity?: string;
  unit?:     string;
  notes?:    string;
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

  updateGroceryItem: async (id: string, data: UpdateGroceryItemData): Promise<GroceryItem> => {
    const response = await ApiClient.patch<GroceryItem>(`/grocery/${id}`, data);
    return response.data;
  },

  deleteGroceryItem: async (id: string): Promise<void> => {
    await ApiClient.delete(`/grocery/${id}`);
  },

  updateGroceryItem: async (id: string, data: UpdateGroceryItemData): Promise<GroceryItem> => {
    const response = await ApiClient.patch<GroceryItem>(`/grocery/${id}`, data);
    return response.data;
  },

  markAsPurchased: async (id: string): Promise<void> => {
    await ApiClient.patch(`/grocery/${id}/purchase`, {});
  },
};

export default groceryApi;
