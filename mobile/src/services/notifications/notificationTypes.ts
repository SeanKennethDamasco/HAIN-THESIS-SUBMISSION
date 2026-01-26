export enum NotificationType {
  MEAL_REMINDER = 'meal_reminder',
  EXPIRY_WARNING = 'expiry_warning',
  SHOPPING_LIST = 'shopping_list',
  RECIPE_SUGGESTION = 'recipe_suggestion',
  MEAL_PLAN_READY = 'meal_plan_ready',
}

export interface NotificationData {
  type: NotificationType;
  id: string;
  title: string;
  body: string;
  data?: Record<string, any>;
}

export interface MealReminderData extends NotificationData {
  type: NotificationType.MEAL_REMINDER;
  data: {
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    recipeId: string;
    recipeName: string;
    scheduledTime: string;
  };
}

export interface ExpiryWarningData extends NotificationData {
  type: NotificationType.EXPIRY_WARNING;
  data: {
    itemId: string;
    itemName: string;
    expiryDate: string;
    daysUntilExpiry: number;
  };
}

export interface ShoppingListData extends NotificationData {
  type: NotificationType.SHOPPING_LIST;
  data: {
    itemCount: number;
    reminderType: 'weekly' | 'before_meal_plan';
  };
}

export interface RecipeSuggestionData extends NotificationData {
  type: NotificationType.RECIPE_SUGGESTION;
  data: {
    recipeIds: string[];
    reason: string;
  };
}

export interface MealPlanReadyData extends NotificationData {
  type: NotificationType.MEAL_PLAN_READY;
  data: {
    mealPlanId: string;
    daysCount: number;
    startDate: string;
    endDate: string;
  };
}

export type AnyNotificationData =
  | MealReminderData
  | ExpiryWarningData
  | ShoppingListData
  | RecipeSuggestionData
  | MealPlanReadyData;
