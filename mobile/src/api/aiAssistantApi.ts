import ApiClient from "./client";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

export interface ChatSession {
  id: string;
  userId: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface SendMessageRequest {
  sessionId?: string;
  message: string;
  context?: {
    recipeId?: string;
    pantryItems?: string[];
    preferences?: Record<string, any>;
  };
}

export interface SendMessageResponse {
  sessionId: string;
  message: ChatMessage;
  suggestions?: string[];
}

export interface CookingTip {
  id: string;
  title: string;
  content: string;
  category: string;
  relatedTopics: string[];
}

export const aiAssistantApi = {
  /**
   * Send a message to the AI cooking assistant
   */
  sendMessage: async (
    request: SendMessageRequest,
  ): Promise<SendMessageResponse> => {
    const response = await ApiClient.post<SendMessageResponse>(
      "/ai/chat",
      request,
    );
    return response.data;
  },

  /**
   * Get chat session history
   */
  getChatSession: async (sessionId: string): Promise<ChatSession> => {
    const response = await ApiClient.get<ChatSession>(`/ai/chat/${sessionId}`);
    return response.data;
  },

  /**
   * Get all chat sessions for user
   */
  getChatSessions: async (): Promise<ChatSession[]> => {
    const response = await ApiClient.get<ChatSession[]>("/ai/chat/sessions");
    return response.data;
  },

  /**
   * Delete a chat session
   */
  deleteChatSession: async (sessionId: string): Promise<void> => {
    await ApiClient.delete(`/ai/chat/${sessionId}`);
  },

  /**
   * Get cooking tips based on query
   */
  getCookingTips: async (query: string): Promise<CookingTip[]> => {
    const response = await ApiClient.get<CookingTip[]>("/ai/tips", {
      params: { query },
    });
    return response.data;
  },

  /**
   * Ask for recipe suggestions based on ingredients
   */
  suggestRecipes: async (ingredients: string[]): Promise<any> => {
    const response = await ApiClient.post("/ai/suggest-recipes", {
      ingredients,
    });
    return response.data;
  },

  /**
   * Get substitution suggestions for an ingredient
   */
  getSubstitutions: async (
    ingredient: string,
    context?: string,
  ): Promise<string[]> => {
    const response = await ApiClient.get<string[]>("/ai/substitutions", {
      params: { ingredient, context },
    });
    return response.data;
  },

  /**
   * Convert recipe measurements
   */
  convertMeasurement: async (
    amount: number,
    fromUnit: string,
    toUnit: string,
  ): Promise<number> => {
    const response = await ApiClient.get<{ result: number }>("/ai/convert", {
      params: { amount, fromUnit, toUnit },
    });
    return response.data.result;
  },
};

export default aiAssistantApi;
