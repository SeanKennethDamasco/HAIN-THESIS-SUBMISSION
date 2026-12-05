import React, { useEffect, useState } from "react";
import { useAuthStore } from "../../store/authStore";
import FoodListEditor, { FoodSection } from "../../components/FoodListEditor";

// ─── Major allergens ─────────────────────────────────────────────────────────
// The internationally recognised major food allergens (US FDA "Big 9", plus
// mustard and celery from the EU's 14). The saved names stay exactly as
// before — the server maps them to recipes (server/src/utils/allergens.js),
// so don't rename them. The hints say what each one covers.

const MAJOR_ALLERGENS: FoodSection = {
  title: "Major allergens",
  options: [
    { value: "Milk", hint: "Cheese, butter, cream, yogurt" },
    { value: "Egg", hint: "Eggs, mayonnaise, salted egg, balut" },
    { value: "Fish", hint: "All fish, patis, bagoong" },
    { value: "Shellfish", hint: "Shrimp, crab, squid, clams, mussels" },
    { value: "Tree Nuts", hint: "Cashew, almond, walnut, pili" },
    { value: "Peanuts", hint: "Peanuts, peanut butter, kare-kare sauce" },
    { value: "Wheat", hint: "Flour, bread, pasta, soy sauce (gluten)" },
    { value: "Soybean", hint: "Soy sauce, tofu, tokwa, taho, miso" },
    { value: "Sesame", hint: "Sesame seeds, sesame oil, tahini" },
    { value: "Mustard", hint: "Mustard, mustard seeds" },
    { value: "Celery", hint: "Celery stalks, leaves and seeds" },
  ],
};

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

export default function AllergensScreen() {
  const { user, updateProfile, loadUser } = useAuthStore();
  const [isFetching, setIsFetching] = useState(true);

  // Fresh profile on open
  useEffect(() => {
    loadUser().finally(() => setIsFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <FoodListEditor
      title="Allergens"
      intro="Select any food allergies. Dishes that contain them are left out of your meal suggestions and AI meal plans."
      note="HAIN checks recipe ingredients, but can't guarantee a dish is allergen-free. Always read product labels."
      sections={[MAJOR_ALLERGENS]}
      searchExtras={EXTENDED_FOODS}
      dietaryLabels={DIETARY_LABELS}
      searchPlaceholder="Search or add another allergen"
      addedTitle="Other allergens"
      saved={user?.allergens ?? []}
      isFetching={isFetching}
      onSave={(allergens) => updateProfile({ allergens })}
      savedMessage="Your allergens have been updated."
    />
  );
}
