import React, { useEffect, useState } from "react";
import { useAuthStore } from "../../store/authStore";
import FoodListEditor, { FoodSection } from "../../components/FoodListEditor";

// ─── Common foods people avoid ───────────────────────────────────────────────
// Grouped like a menu. Anything else can be searched or typed in.

const COMMON_FOOD_SECTIONS: FoodSection[] = [
  {
    title: "Meat & poultry",
    options: [{ value: "Chicken" }, { value: "Pork" }, { value: "Beef" }, { value: "Liver" }],
  },
  {
    title: "Fish & seafood",
    options: [
      { value: "Fish" },
      { value: "Salmon" },
      { value: "Tuna" },
      { value: "Shrimp" },
      { value: "Shellfish", hint: "Crab, squid, clams, mussels" },
      { value: "Bagoong" },
    ],
  },
  {
    title: "Vegetables & fruit",
    options: [
      { value: "Ampalaya", hint: "Bitter gourd" },
      { value: "Eggplant", hint: "Talong" },
      { value: "Okra" },
      { value: "Mushroom" },
      { value: "Celery" },
      { value: "Cilantro", hint: "Wansoy" },
      { value: "Avocado" },
      { value: "Raisins" },
    ],
  },
  {
    title: "Other",
    options: [
      { value: "Egg" },
      { value: "Milk" },
      { value: "Tofu" },
      { value: "Soybean" },
      { value: "Peanuts" },
      { value: "Tree Nuts" },
      { value: "Sesame" },
      { value: "Honey" },
      { value: "Mayonnaise" },
      { value: "Chili", hint: "Spicy dishes" },
    ],
  },
];

// ─── Extended search list (shown in dropdown only) ───────────────────────────

const EXTENDED_FOODS = [
  // Vegetables
  "Broccoli", "Cauliflower", "Spinach", "Kale", "Lettuce", "Cabbage",
  "Carrot", "Potato", "Sweet Potato", "Tomato", "Cucumber", "Zucchini",
  "Eggplant", "Bell Pepper", "Chili Pepper", "Onion", "Garlic", "Ginger",
  "Corn", "Peas", "Green Beans", "Asparagus", "Mushroom", "Leek",
  "Radish", "Beet", "Pumpkin", "Squash", "Artichoke", "Brussels Sprouts",
  "Bok Choy", "Bitter Gourd", "Moringa", "Taro",
  "Celery Root", "Fennel", "Watercress", "Endive", "Turnip",
  "Parsnip", "Kohlrabi", "Rapini", "Swiss Chard", "Arugula",
  "Shallot", "Spring Onion", "Chives", "Nori", "Seaweed",
  // Filipino Vegetables & Leaves
  "Kangkong", "Pechay", "Kamote Tops", "Taro Leaves", "Sitaw",
  "Patola", "Upo", "Singkamas", "Kadios", "Saluyot", "Alugbati",
  "Kulitis", "Pako", "Sigarilyas", "Dahon ng Sili", "Labanos",
  "Bataw", "Banana Blossom", "Puso ng Saging", "Gabi Stalks",
  "Malunggay Pods",

  // Fruits
  "Apple", "Banana", "Mango", "Pineapple", "Papaya", "Watermelon",
  "Strawberry", "Blueberry", "Grape", "Orange", "Lemon", "Lime",
  "Coconut", "Lychee", "Durian", "Jackfruit", "Guava", "Passion Fruit",
  "Kiwi", "Peach", "Pear", "Cherry", "Plum", "Fig", "Pomelo",
  "Apricot", "Nectarine", "Persimmon", "Dragonfruit",
  "Raspberry", "Blackberry", "Cranberry", "Cantaloupe", "Honeydew",
  "Dates", "Prunes",
  // Filipino Fruits
  "Santol", "Siniguelas", "Chico", "Atis", "Guyabano", "Balimbing",
  "Kamias", "Dalandan", "Dayap", "Calamansi",
  "Marang", "Rambutan", "Mangosteen", "Lansones",

  // Grains & Starches
  "Rice", "White Rice", "Brown Rice", "Glutinous Rice", "Rice Flour",
  "Wheat", "Oats", "Barley", "Bread", "Pasta", "Noodles", "Quinoa",
  "Corn Flour", "Cassava", "Sago", "Galapong", "Ube",
  "Millet", "Buckwheat", "Rye", "Spelt", "Amaranth",
  "Tapioca", "Arrowroot", "Potato Starch",

  // Meat (General)
  "Lamb", "Duck", "Turkey", "Quail", "Goat", "Carabao",
  "Veal", "Venison", "Rabbit", "Horse",
  "Chicken Liver", "Chicken Gizzard", "Chicken Blood",
  "Pork Blood", "Pork Intestine",
  // Filipino Processed Meats
  "Longganisa", "Tocino", "Tapa", "Corned Beef", "Hotdog",
  "Spam", "Skinless Longganisa", "Chorizo",
  "Ham", "Bacon", "Sausage",
  // Seafood — Local Filipino
  "Galunggong", "Hito", "Dalag", "Lapu-lapu", "Tanigue", "Maya-maya",
  "Tahong", "Halaan", "Alimango", "Sugpo", "Danggit",
  "Talangka", "Balut", "Espada", "Samaral", "Apahap", "Pampano",
  // Seafood — General
  "Crab", "Lobster", "Squid", "Clams", "Oyster", "Sardine",
  "Anchovies", "Tilapia", "Bangus", "Scallops", "Mussels",
  "Mackerel", "Cod", "Halibut", "Swordfish", "Herring",
  "Trout", "Bass", "Snapper", "Catfish", "Flounder",
  // Plant-based Proteins
  "Tempeh", "Seitan", "Tokwa",
  "Lentils", "Chickpeas", "Black Beans", "Kidney Beans", "Mung Beans",
  "Navy Beans", "Pinto Beans", "Edamame", "Fava Beans",

  // Dairy & Alternatives
  "Butter", "Cheese", "Cream", "Yogurt", "Ice Cream", "Whey",
  "Almond Milk", "Oat Milk", "Coconut Milk", "Latik",
  "Sour Cream", "Cream Cheese", "Cottage Cheese", "Ghee",
  "Evaporated Milk", "Condensed Milk", "Heavy Cream", "Half and Half",

  // Condiments & Sauces
  "Soy Sauce", "Fish Sauce", "Vinegar", "Mustard", "Ketchup",
  "Chili Sauce", "Oyster Sauce", "Hoisin Sauce", "Miso", "MSG",
  "Achuete", "Bagoong Alamang", "Itlog na Maalat",
  "Worcestershire Sauce", "Teriyaki Sauce", "Tahini", "Sriracha",
  "Ranch", "Barbecue Sauce", "Hot Sauce", "Pesto", "Hummus",
  "Sambal", "Gochujang", "Chili Oil", "Sesame Oil", "Olive Oil",

  // Spices, Herbs & Aromatics
  "Sugar", "Salt", "Black Pepper", "Coriander", "Cilantro",
  "Turmeric", "Cumin", "Paprika", "Cinnamon", "Anise",
  "Pandan", "Tanglad", "Siling Labuyo", "Siling Haba",
  "Laurel", "Recado", "Sampaloc",
  "Oregano", "Thyme", "Rosemary", "Basil", "Mint", "Parsley",
  "Dill", "Cardamom", "Cloves", "Nutmeg", "Saffron", "Vanilla",
  "Bay Leaf", "Lemongrass", "Star Anise", "Fennel Seeds",
  "Mustard Seeds", "Fenugreek", "All spice", "White Pepper",

  // Nuts & Seeds
  "Cashew", "Almond", "Walnut", "Pistachio", "Macadamia",
  "Sunflower Seeds", "Chia Seeds", "Flaxseeds", "Hemp Seeds",
  "Pumpkin Seeds", "Poppy Seeds", "Sesame Seeds", "Pine Nuts",
  "Hazelnuts", "Pecans", "Brazil Nuts", "Coconut Flakes",

  // Filipino Dessert Ingredients
  "Nata de Coco", "Kaong", "Macapuno", "Gulaman",
  "Ube Halaya", "Saba Banana", "Pinipig",
];


// Terms that are dietary labels, not food/ingredients
const DIETARY_LABELS = new Set([
  "vegan", "vegetarian", "pescatarian", "halal", "kosher",
  "gluten-free", "gluten free", "dairy-free", "dairy free",
  "soy-free", "soy free", "nut-free", "nut free",
  "low-carb", "low carb", "keto", "paleo",
  "no restrictions", "omnivore",
]);

// ─── Component ────────────────────────────────────────────────────────────────

export default function DislikedFoodsScreen() {
  const { user, updateProfile, loadUser } = useAuthStore();
  const [isFetching, setIsFetching] = useState(true);

  // Fresh profile on open
  useEffect(() => {
    loadUser().finally(() => setIsFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <FoodListEditor
      title="Disliked Foods"
      intro="Select foods you'd rather not eat. We'll leave dishes with them out of your meal suggestions and AI meal plans."
      sections={COMMON_FOOD_SECTIONS}
      searchExtras={EXTENDED_FOODS}
      dietaryLabels={DIETARY_LABELS}
      searchPlaceholder="Search or add a food"
      addedTitle="Added by you"
      saved={user?.disliked_foods ?? []}
      isFetching={isFetching}
      onSave={(dislikedFoods) => updateProfile({ dislikedFoods })}
      savedMessage="Your disliked foods have been updated."
    />
  );
}
