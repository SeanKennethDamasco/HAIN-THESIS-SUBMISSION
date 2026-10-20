/**
 * Option lists for the create/edit recipe form — served to the app by
 * GET /feed/posts/recipe-options, and used to check AI recipe drafts
 * (/recipe-draft) so they only ever contain values the form accepts.
 */
export const RECIPE_OPTIONS = {
  cuisines:       ["Filipino", "American", "Chinese", "Italian", "Japanese", "Korean", "Indian", "Mexican", "Thai", "Spanish", "French", "Middle Eastern", "Other"],
  mealTypes:      ["All Day", "Breakfast", "Brunch", "Lunch", "Dinner", "Snack", "Midnight Snack"],
  courses:        ["Appetizer", "Starch", "Main Course", "Side Course", "Palate Cleanser", "Dessert", "Soup", "Salad"],
  foodCategories: ["Legumes", "Bread", "Rice", "Fruit", "Protein", "Grain", "Egg", "Vegetable", "Nuts", "Seafood", "Beverage", "Dairy", "Condiment", "Noodles", "Pasta", "Rice Cake"],
  allergens:      ["Contains Nuts", "Contains Gluten", "Contains Dairy", "Contains Eggs", "Contains Shellfish", "Contains Soy", "Contains Sesame", "Dairy-Free", "Gluten-Free", "Nut-Free"],
  dietaryTags:    ["High-Protein", "High-Carb", "Dairy-Free", "Pescatarian", "Vegetarian", "Vegan", "Egg-Free", "Soy-Free", "Shellfish-Free", "Gluten-Free", "Nut-Free", "Low-Carb", "Keto-Friendly"],
  units:          ["g", "kg", "mg", "oz", "lb", "ml", "L", "cups", "tbsp", "tsp", "pcs", "cloves", "heads", "bunches", "packs", "cans", "bottles", "sachets", "slices", "whole", "leaves", "stalks", "pinch"],
};
