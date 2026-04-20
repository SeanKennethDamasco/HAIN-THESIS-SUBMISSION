import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
  Keyboard,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";
import { useUIStore } from "../../store/uiStore";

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
  // Specific parts with distinct relevance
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
  "Mustard Seeds", "Fenugreek", "Allspice", "White Pepper",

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

export default function FoodPreference() {
  const navigation = useNavigation();
  const { user, updateProfile, loadUser } = useAuthStore();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);

  const [selected, setSelected] = useState<string[]>([]);
  const [pendingSelections, setPendingSelections] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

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

  // Track keyboard visibility so button doesn't lift above keyboard
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Sync selections from loaded user
  useEffect(() => {
    setSelected(user?.food_preferences ?? []);
  }, [user]);

  const toggleFood = (item: string) => {
    setSelected((prev) =>
      prev.includes(item) ? prev.filter((f) => f !== item) : [...prev, item],
    );
  };

  const removeFood = (item: string) => {
    setSelected((prev) => prev.filter((f) => f !== item));
  };

  const togglePending = (item: string) => {
    const trimmed = item.trim();
    if (!trimmed) return;
    if (DIETARY_LABELS.has(trimmed.toLowerCase())) {
      Alert.alert("Invalid Entry", "Please enter a specific food or ingredient only.");
      return;
    }
    setPendingSelections((prev) =>
      prev.includes(trimmed) ? prev.filter((f) => f !== trimmed) : [...prev, trimmed],
    );
  };

  const confirmPending = () => {
    if (pendingSelections.length === 0) return;
    setSelected((prev) => {
      const existingLower = prev.map((s) => s.toLowerCase());
      const newItems = pendingSelections.filter(
        (item) => !existingLower.includes(item.toLowerCase()),
      );
      return [...prev, ...newItems];
    });
    setPendingSelections([]);
    setSearchQuery("");
    setShowDropdown(false);
  };

  const closeSearch = () => {
    setPendingSelections([]);
    setSearchQuery("");
    setShowDropdown(false);
  };

  const hasChanged =
    JSON.stringify([...(user?.food_preferences ?? [])].sort()) !==
    JSON.stringify([...selected].sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updateProfile({ foodPreferences: selected });
      Alert.alert("Saved", "Your food preferences have been updated.");
    } catch (error: any) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to save preferences.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const filteredFoods = COMMON_FOODS.filter((item) =>
    item.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const dropdownItems = (() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const selectedLower = selected.map((s) => s.toLowerCase());

    const matched = [...COMMON_FOODS, ...ALL_SEARCHABLE_FOODS].filter(
      (item) =>
        item.toLowerCase().includes(q) &&
        !selectedLower.includes(item.toLowerCase()),
    );

    // Score by where the query matches:
    // 0 = first word starts with query (highest relevance)
    // 1 = second word starts with query
    // 2 = third+ word starts with query
    // 99 = only a mid-word/contains match
    const score = (item: string) => {
      const words = item.toLowerCase().split(/\s+/);
      for (let i = 0; i < words.length; i++) {
        if (words[i].startsWith(q)) return i;
      }
      return 99;
    };

    return matched.sort((a, b) => {
      const diff = score(a) - score(b);
      if (diff !== 0) return diff;
      return a.localeCompare(b);
    });
  })();


  if (isFetching) {
    return (
      <SafeAreaView className="flex-1 bg-gray-50 items-center justify-center">
        <ActivityIndicator size="large" color="#194132" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Food Preferences
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 140, paddingTop: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Title */}
        <View className="px-5 mb-5">
          <Text className="font-bold text-[#194132] leading-tight" style={{ fontSize: 21.5 }}>
            Please let us know what foods{"\n"}you prefer not to eat.
          </Text>
        </View>

        {/* Search bar + dropdown */}
        <View className="px-5 mb-5">
          <View className="flex-row items-center bg-white border border-gray-200 rounded-2xl px-4 py-1 shadow-sm">
            <Ionicons name="search-outline" size={18} color="#9CA3AF" />
            <TextInput
              className="flex-1 ml-2 text-base text-gray-700"
              placeholder="Search food to add..."
              placeholderTextColor="#9CA3AF"
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setShowDropdown(text.trim().length > 0);
                if (text.trim().length === 0) setPendingSelections([]);
              }}
              onFocus={() => setShowDropdown(searchQuery.trim().length > 0)}
              returnKeyType="search"
            />
            {/* Add button — shown when there are pending selections */}
            {pendingSelections.length > 0 && (
              <TouchableOpacity
                onPress={confirmPending}
                className="bg-[#E8763A] rounded-lg px-2.5 py-1 ml-2"
              >
                <Text className="text-white text-sm font-bold">
                  Add {pendingSelections.length}
                </Text>
              </TouchableOpacity>
            )}
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={closeSearch} className="ml-2">
                <Ionicons name="close-circle" size={18} color="#9CA3AF" />
              </TouchableOpacity>
            )}
          </View>

          {/* Dropdown list — multi-select */}
          {showDropdown && dropdownItems.length > 0 && (
            <View className="bg-white border border-gray-200 rounded-2xl mt-1 shadow-md overflow-hidden">
              {dropdownItems.map((item, index) => {
                const isPending = pendingSelections.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => togglePending(item)}
                    className={`flex-row items-center justify-between px-4 py-3 ${
                      index < dropdownItems.length - 1 ? "border-b border-gray-100" : ""
                    } ${isPending ? "bg-[#FFF4EE]" : ""}`}
                  >
                    <Text className={`text-base flex-1 ${isPending ? "text-[#E8763A] font-semibold" : "text-gray-700"}`}>
                      {item}
                    </Text>
                    <Ionicons
                      name={isPending ? "checkmark-circle" : "add-circle-outline"}
                      size={18}
                      color={isPending ? "#E8763A" : "#9CA3AF"}
                    />
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>

        {/* "Not to my liking" — selected chips */}
        {selected.length > 0 && (
          <View className="px-5 mb-5">
            <Text className="text-base font-semibold text-gray-500 mb-3">
              Not to my liking
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {selected.map((item) => (
                <TouchableOpacity
                  key={item}
                  onPress={() => removeFood(item)}
                  className="flex-row items-center bg-white border border-[#E8763A] rounded-full px-3 py-1.5"
                >
                  <Text className="text-base text-[#194132] mr-1.5">
                    {item}
                  </Text>
                  <Ionicons name="close-circle" size={15} color="#E8763A" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Common products grid — hidden when search is active */}
        {!showDropdown && (
          <View className="px-5 mb-4">
            <Text className="text-base font-semibold text-gray-500 mb-3">
              Common products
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
                      className={`text-base mr-1.5 ${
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
            </View>
          </View>
        )}

      </ScrollView>

      {/* Save button — fixed at bottom, hidden when search or keyboard is active */}
      {!showDropdown && !keyboardVisible && (
        <View className="absolute bottom-6 left-0 right-0 px-5 pb-8 pt-5 bg-gray-50" pointerEvents="box-none">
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
      )}
    </SafeAreaView>
  );
}