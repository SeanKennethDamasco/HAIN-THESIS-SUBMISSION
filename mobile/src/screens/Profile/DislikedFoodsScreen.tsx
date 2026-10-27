import React, { useState, useEffect } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";
import { sanitizeFoodNameInput } from "../../utils/validation";
import { hainAlert } from "../../components/hainAlert";
import { matchesFoodSearch } from "../../utils/foodSearch";
import { SkeletonChips } from "../../components/Skeleton";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";

// ─── Common food items ────────────────────────────────────────────────────────

const COMMON_FOODS = [
  "Shrimp", "Peanuts", "Egg",
  "Honey", "Sesame", "Avocado",
  "Shellfish", "Soybean", "Milk",
  "Fish", "Tree Nuts", "Celery",
  "Salmon", "Chicken", "Beef",
  "Tuna", "Mayonnaise", "Okra",
  "Raisins", "Liver", "Tofu",
  "Pork", "Bagoong",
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

// Combined list for search (no duplicates)
const ALL_SEARCHABLE_FOODS = [
  ...EXTENDED_FOODS.filter(
    (f) => !COMMON_FOODS.map((c) => c.toLowerCase()).includes(f.toLowerCase()),
  ),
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
  const navigation = useNavigation();
  const { user, updateProfile, loadUser } = useAuthStore();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);

  const [selected, setSelected] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  // "Other": type a food that isn't in the list.
  const [showOther, setShowOther] = useState(false);
  const [otherText, setOtherText] = useState("");
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Hide tab bar while on screen
  useFocusEffect(
    React.useCallback(() => {
      setTabBarHidden(true);
      return () => setTabBarHidden(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  // Fetch fresh user on mount
  useEffect(() => {
    loadUser().finally(() => setIsFetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync selections from loaded user
  useEffect(() => {
    setSelected(user?.disliked_foods ?? []);
  }, [user]);

  const toggleFood = (item: string) => {
    setSelected((prev) =>
      prev.includes(item) ? prev.filter((f) => f !== item) : [...prev, item],
    );
  };

  const removeFood = (item: string) => {
    setSelected((prev) => prev.filter((f) => f !== item));
  };

  const addFromDropdown = (item: string) => {
    const trimmed = item.trim();
    if (!trimmed) return;
    if (DIETARY_LABELS.has(trimmed.toLowerCase())) {
      hainAlert("Invalid Entry", "Please enter a specific food or ingredient only.");
      return;
    }
    if (!selected.map((s) => s.toLowerCase()).includes(trimmed.toLowerCase())) {
      setSelected((prev) => [...prev, trimmed]);
    }
    setSearchQuery("");
    setShowDropdown(false);
  };

  const hasChanged =
    JSON.stringify([...(user?.disliked_foods ?? [])].sort()) !==
    JSON.stringify([...selected].sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateProfile({ dislikedFoods: selected });
      hainAlert("Saved", "Your disliked foods have been updated.");
    } catch (error: any) {
      hainAlert(
        "Error",
        error.response?.data?.error || "Failed to save preferences.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const filteredFoods = COMMON_FOODS.filter((item) =>
    matchesFoodSearch(item, searchQuery),
  );

  const dropdownItems = searchQuery.trim()
    ? [...COMMON_FOODS, ...ALL_SEARCHABLE_FOODS]
        .filter(
          (item) =>
            item.toLowerCase().startsWith(searchQuery.toLowerCase()) &&
            !selected.map((s) => s.toLowerCase()).includes(item.toLowerCase()),
        )
        .sort((a, b) => a.localeCompare(b))
    : [];

  if (isFetching) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50">
        <SkeletonChips count={12} style={{ paddingTop: 56 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 py-5">
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <View className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center shadow-sm">
            <Ionicons name="chevron-back" size={20} color="#374151" />
          </View>
        </TouchableOpacity>
      </View>

      {/* Keeps the "Other" field above the keyboard */}
      <KeyboardAvoidingView style={{ flex: 1 }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 140 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Title */}
        <View className="px-5 mb-5">
          <Text className="text-2xl font-bold text-[#194132] leading-tight">
            Please let us know what foods{"\n"}you prefer not to eat.
          </Text>
        </View>

        {/* Search bar + dropdown */}
        <View className="px-5 mb-5">
          <View className="flex-row items-center bg-white border border-gray-200 rounded-2xl px-4 py-1.5 shadow-sm">
            <Ionicons name="search-outline" size={18} color="#9CA3AF" />
            <TextInput
              className="flex-1 ml-2 text-sm text-gray-700"
              placeholder="Search food to add..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={(text) => {
                const clean = sanitizeFoodNameInput(text);
                setSearchQuery(clean);
                setShowDropdown(clean.trim().length > 0);
              }}
              onFocus={() => setShowDropdown(searchQuery.trim().length > 0)}
              returnKeyType="search"
              onSubmitEditing={() => addFromDropdown(searchQuery)}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => { setSearchQuery(""); setShowDropdown(false); }}>
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Dropdown list */}
          {showDropdown && dropdownItems.length > 0 && (
            <View className="bg-white border border-gray-200 rounded-2xl mt-1 shadow-md overflow-hidden">
              {dropdownItems.map((item, index) => (
                <TouchableOpacity
                  key={item}
                  onPress={() => addFromDropdown(item)}
                  className={`flex-row items-center justify-between px-4 py-3 ${
                    index < dropdownItems.length - 1 ? "border-b border-gray-100" : ""
                  }`}
                >
                  <Text className="text-sm text-gray-700">{item}</Text>
                  <Ionicons name="add-circle-outline" size={18} color="#E8763A" />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* No matches — offer to add the typed value as a custom entry */}
          {showDropdown && dropdownItems.length === 0 && searchQuery.trim().length > 0 && (
            <View className="bg-white border border-gray-200 rounded-2xl mt-1 shadow-md overflow-hidden">
              <TouchableOpacity
                onPress={() => addFromDropdown(searchQuery)}
                className="flex-row items-center justify-between px-4 py-3"
              >
                <Text className="text-sm text-gray-700">
                  Add "{searchQuery.trim()}"
                </Text>
                <Ionicons name="add-circle-outline" size={18} color="#E8763A" />
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* "Not to my liking" — selected chips */}
        {selected.length > 0 && (
          <View className="px-5 mb-5">
            <Text className="text-sm font-medium text-gray-500 mb-3">
              Not to my liking
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {selected.map((item) => (
                <TouchableOpacity
                  key={item}
                  onPress={() => removeFood(item)}
                  className="flex-row items-center bg-white border border-[#E8763A] rounded-full px-3 py-1.5"
                >
                  <Text className="text-sm font-medium text-[#194132] mr-1.5">
                    {item}
                  </Text>
                  <Ionicons name="close-circle" size={15} color="#E8763A" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Common foods grid */}
        <View className="px-5 mb-4">
          <Text className="text-sm font-medium text-gray-500 mb-3">
            Common Foods
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {filteredFoods.map((item) => {
              const isSelected = selected.includes(item);
              return (
                <TouchableOpacity
                  key={item}
                  onPress={() => toggleFood(item)}
                  activeOpacity={0.75}
                  className={`flex-row items-center rounded-full px-3 py-2 border ${
                    isSelected
                      ? "bg-[#E8763A] border-[#E8763A]"
                      : "bg-white border-gray-200"
                  }`}
                >
                  <Text
                    className={`text-sm font-medium mr-1.5 ${
                      isSelected ? "text-white" : "text-gray-700"
                    }`}
                  >
                    {item}
                  </Text>
                  <Ionicons
                    name={isSelected ? "checkmark" : "add-circle-outline"}
                    size={16}
                    color={isSelected ? "white" : "#6B7280"}
                  />
                </TouchableOpacity>
              );
            })}
            {!searchQuery.trim() && (
              <TouchableOpacity
                onPress={() => setShowOther((v) => !v)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Other: add a food that isn't listed"
                className={`flex-row items-center rounded-full px-3 py-2 border ${
                  showOther ? "border-[#E8763A]" : "border-gray-200"
                } bg-white`}
              >
                <Text className="text-sm font-medium mr-1.5 text-gray-700">Other</Text>
                <Ionicons name={showOther ? "chevron-up" : "create-outline"} size={16} color="#6B7280" />
              </TouchableOpacity>
            )}
          </View>

          {showOther && !searchQuery.trim() && (
            <View className="flex-row items-center mt-3 gap-2">
              <TextInput
                className="flex-1 bg-white border border-gray-200 rounded-2xl px-4 py-3 text-sm text-gray-700"
                placeholder="Type a food you don't eat (e.g. ampalaya)"
                placeholderTextColor="#9CA3AF"
                value={otherText}
                onChangeText={(text) => setOtherText(sanitizeFoodNameInput(text))}
                returnKeyType="done"
                autoFocus
                onSubmitEditing={() => {
                  addFromDropdown(otherText);
                  setOtherText("");
                }}
              />
              <TouchableOpacity
                onPress={() => {
                  addFromDropdown(otherText);
                  setOtherText("");
                }}
                disabled={!otherText.trim()}
                className={`rounded-2xl px-4 py-3 bg-[#194132] ${otherText.trim() ? "" : "opacity-40"}`}
              >
                <Text className="text-white text-sm font-semibold">Add</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Save button — fixed at bottom */}
      <View className="absolute bottom-6 left-0 right-0 px-5 pb-8 pt-5 bg-gray-50">
        <TouchableOpacity
          onPress={handleSave}
          disabled={isSaving || !hasChanged}
          className={`rounded-2xl py-4 items-center ${
            isSaving || !hasChanged ? "bg-[#194132] opacity-40" : "bg-[#194132]"
          }`}
        >
          {isSaving ? (
            <ActivityIndicator color="white" />
          ) : (
            <Text className="text-white text-base font-semibold">
              Save Preferences
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
