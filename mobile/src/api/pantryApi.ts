import apiClient from './client';

export interface PantryItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  category: string;
  expiryDate?: string;
  location?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePantryItemData {
  name: string;
  quantity: number;
  unit: string;
  category: string;
  expiryDate?: string;
  location?: string;
  notes?: string;
}

export const pantryApi = {
  /**
   * Get all pantry items
   */
  getPantryItems: async (): Promise<PantryItem[]> => {
    const response = await apiClient.get<PantryItem[]>('/pantry');
    return response.data;
  },

  /**
   * Get a single pantry item by ID
   */
  getPantryItemById: async (id: string): Promise<PantryItem> => {
    const response = await apiClient.get<PantryItem>(`/pantry/${id}`);
    return response.data;
  },

  /**
   * Get pantry items by category
   */
  getPantryItemsByCategory: async (category: string): Promise<PantryItem[]> => {
    const response = await apiClient.get<PantryItem[]>('/pantry', {
      params: { category },
    });
    return response.data;
  },

  /**
   * Create a new pantry item
   */
  createPantryItem: async (data: CreatePantryItemData): Promise<PantryItem> => {
    const response = await apiClient.post<PantryItem>('/pantry', data);
    return response.data;
  },

  /**
   * Update an existing pantry item
   */
  updatePantryItem: async (id: string, data: Partial<CreatePantryItemData>): Promise<PantryItem> => {
    const response = await apiClient.put<PantryItem>(`/pantry/${id}`, data);
    return response.data;
  },

  /**
   * Delete a pantry item
   */
  deletePantryItem: async (id: string): Promise<void> => {
    await apiClient.delete(`/pantry/${id}`);
  },

  /**
   * Update pantry item quantity
   */
  updateQuantity: async (id: string, quantity: number): Promise<PantryItem> => {
    const response = await apiClient.patch<PantryItem>(`/pantry/${id}/quantity`, {
      quantity,
    });
    return response.data;
  },

  /**
   * Get expiring items (within specified days)
   */
  getExpiringItems: async (days: number = 7): Promise<PantryItem[]> => {
    const response = await apiClient.get<PantryItem[]>('/pantry/expiring', {
      params: { days },
    });
    return response.data;
  },

  /**
   * Bulk add pantry items
   */
  bulkAddItems: async (items: CreatePantryItemData[]): Promise<PantryItem[]> => {
    const response = await apiClient.post<PantryItem[]>('/pantry/bulk', {
      items,
    });
    return response.data;
  },
};

export default pantryApi;
