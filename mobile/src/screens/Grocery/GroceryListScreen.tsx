import React, { useState, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  Animated,
  PanResponder,
  StyleSheet,
  LayoutAnimation,
  UIManager,
  Platform,
  Keyboard,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { MaterialCommunityIcons } from "@expo/vector-icons";

if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ─── Types ───────────────────────────────────────────────────────────────────

type MCIcon = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

type GroceryCategory = {
  label: string;
  icon: MCIcon;
};

type GroceryFolder = {
  id: string;
  name: string;
  itemCount: number;
  category: string;
  icon: MCIcon;
};

// ─── Constants ───────────────────────────────────────────────────────────────

const FOLDER_ICON_BG = "rgba(194, 98, 42, 0.12)";
const FOLDER_ICON_COLOR = "#c2622a";
const DELETE_THRESHOLD = 0.5;

const GROCERY_CATEGORIES: GroceryCategory[] = [
  { label: "Meat & Poultry",      icon: "food-steak"            },
  { label: "Vegetables",          icon: "tomato"                },
  { label: "Seafood",             icon: "fish"                  },
  { label: "Bakery & Grains",     icon: "baguette"              },
  { label: "Dairy",               icon: "cheese"                },
  { label: "Meals & Recipes",     icon: "silverware-fork-knife" },
  { label: "Condiments & Sauces", icon: "bottle-tonic"          },
  { label: "Shop",                icon: "store"                 },
  { label: "No Category",         icon: "silverware-fork-knife" },
];

// ─── SwipeableFolderCard ─────────────────────────────────────────────────────

const SwipeableFolderCard: React.FC<{
  item: GroceryFolder;
  onPress: () => void;
  onDelete: () => void;
}> = ({ item, onPress, onDelete }) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const cardWidth = useRef(0);

  const snapBack = () => {
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      friction: 8,
      tension: 80,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, gs) =>
        Math.abs(gs.dx) > 8 && Math.abs(gs.dx) > Math.abs(gs.dy),
      onPanResponderMove: (_e, gs) => {
        if (gs.dx < 0) {
          translateX.setValue(Math.max(gs.dx, -cardWidth.current));
        }
      },
      onPanResponderRelease: (_e, gs) => {
        if (gs.dx < -(cardWidth.current * DELETE_THRESHOLD)) {
          Animated.timing(translateX, {
            toValue: -cardWidth.current,
            duration: 180,
            useNativeDriver: true,
          }).start(onDelete);
        } else {
          snapBack();
        }
      },
      onPanResponderTerminate: () => snapBack(),
    }),
  ).current;

  return (
    <View style={{ marginBottom: 12 }}>
      <View
        style={{ borderRadius: 16, overflow: "hidden" }}
        onLayout={(e) => {
          cardWidth.current = e.nativeEvent.layout.width;
        }}
      >
        {/* Red delete zone */}
        <View
          style={{
            ...StyleSheet.absoluteFillObject,
            backgroundColor: "#ef4444",
            borderRadius: 16,
            alignItems: "flex-end",
            justifyContent: "center",
            paddingRight: 24,
          }}
        >
          <Ionicons name="trash-outline" size={26} color="#ffffff" />
        </View>

        {/* Swipeable white card */}
        <Animated.View
          style={{ transform: [{ translateX }] }}
          {...panResponder.panHandlers}
        >
          <TouchableOpacity
            onPress={onPress}
            activeOpacity={0.85}
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 16,
              paddingHorizontal: 16,
              paddingVertical: 16,
              borderWidth: 1,
              borderColor: "#f3f4f6",
              elevation: 2,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.07,
              shadowRadius: 4,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  backgroundColor: FOLDER_ICON_BG,
                  alignItems: "center",
                  justifyContent: "center",
                  marginRight: 14,
                }}
              >
                <MaterialCommunityIcons
                  name={item.icon}
                  size={30}
                  color={FOLDER_ICON_COLOR}
                />
              </View>

              <View style={{ flex: 1 }}>
                <Text
                  style={{ fontSize: 15, fontWeight: "700", color: "#1f2937" }}
                >
                  {item.name}
                </Text>
                <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>
                  {item.category} · {item.itemCount} items
                </Text>
              </View>

              <Ionicons name="chevron-forward" size={18} color="#d1d5db" />
            </View>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </View>
  );
};

// ─── Main Screen ─────────────────────────────────────────────────────────────

export default function GroceryListScreen() {
  const [groceryFolders, setGroceryFolders] = useState<GroceryFolder[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderNameError, setFolderNameError] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<GroceryCategory>(
    GROCERY_CATEGORIES[0],
  );
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  const filteredFolders = searchQuery.trim()
    ? groceryFolders.filter((f) =>
        f.name.toLowerCase().includes(searchQuery.toLowerCase()),
      )
    : groceryFolders;

  const handleDeleteFolder = (id: string) => {
    setGroceryFolders((prev) => prev.filter((f) => f.id !== id));
  };

  const handleCloseCreateFolder = () => {
    Keyboard.dismiss();
    setShowCreateFolderModal(false);
    setNewFolderName("");
    setFolderNameError("");
    setSelectedCategory(GROCERY_CATEGORIES[0]);
    setShowCategoryPicker(false);
  };

  const handleConfirmCreateFolder = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setFolderNameError("Please enter a folder name");
      return;
    }
    const newFolder: GroceryFolder = {
      id: Date.now().toString(),
      name: trimmed,
      itemCount: 0,
      category: selectedCategory.label,
      icon: selectedCategory.icon,
    };
    setGroceryFolders((prev) => [...prev, newFolder]);
    handleCloseCreateFolder();
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: "#f9fafb" }}
      edges={["top", "bottom"]}
    >
      {/* ─── Header ─── */}
      <View
        style={{
          backgroundColor: "#ffffff",
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 12,
          borderBottomWidth: 1,
          borderBottomColor: "#f3f4f6",
        }}
      >
        <Text
          style={{
            fontSize: 22,
            fontWeight: "800",
            color: "#1f2937",
            marginBottom: 12,
          }}
        >
          Grocery List
        </Text>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#f3f4f6",
            borderRadius: 12,
            paddingHorizontal: 12,
            height: 44,
          }}
        >
          <Ionicons name="search-outline" size={18} color="#9ca3af" />
          <TextInput
            style={{ flex: 1, marginLeft: 8, fontSize: 14, color: "#111827" }}
            placeholder="Search folders..."
            placeholderTextColor="#9ca3af"
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
      </View>

      {/* ─── Content ─── */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 120,
        }}
        showsVerticalScrollIndicator={false}
      >
        {filteredFolders.length === 0 ? (
          <View style={{ paddingTop: 60, alignItems: "center" }}>
            <MaterialCommunityIcons
              name="cart-outline"
              size={120}
              color="#c8c8c8"
              style={{ marginBottom: 16 }}
            />
            <Text
              style={{ fontSize: 15, color: "#9ca3af", textAlign: "center" }}
            >
              Your grocery list is empty
            </Text>
            <Text style={{ fontSize: 13, color: "#c4c4c4", marginTop: 4 }}>
              Tap + to create your first folder
            </Text>
          </View>
        ) : (
          filteredFolders.map((item) => (
            <SwipeableFolderCard
              key={item.id}
              item={item}
              onPress={() => console.log("open folder:", item.id)}
              onDelete={() => handleDeleteFolder(item.id)}
            />
          ))
        )}
      </ScrollView>

      {/* ─── FAB ─── */}
      <View style={{ position: "absolute", bottom: 32, alignSelf: "center" }}>
        <TouchableOpacity
          onPress={() => setShowCreateFolderModal(true)}
          style={{
            backgroundColor: "#c2622a",
            width: 56,
            height: 56,
            borderRadius: 28,
            alignItems: "center",
            justifyContent: "center",
            elevation: 6,
            shadowColor: "#c2622a",
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: 0.4,
            shadowRadius: 8,
          }}
        >
          <Ionicons name="add" size={28} color="#ffffff" />
        </TouchableOpacity>
      </View>

      {/* ─── Create Folder Modal ─── */}
      <Modal
        visible={showCreateFolderModal}
        transparent
        animationType="slide"
        onRequestClose={handleCloseCreateFolder}
        statusBarTranslucent
      >
        {/* Backdrop */}
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }}
          activeOpacity={1}
          onPress={handleCloseCreateFolder}
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View
            style={{
              backgroundColor: "#ffffff",
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
            }}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 24,
                paddingTop: 12,
                paddingBottom: 36,
              }}
            >
              {/* Drag handle */}
              <View style={{ alignItems: "center", marginBottom: 8 }}>
                <View
                  style={{
                    width: 40,
                    height: 4,
                    borderRadius: 2,
                    backgroundColor: "#d1d5db",
                  }}
                />
              </View>

              {/* Title */}
              <Text
                style={{
                  textAlign: "center",
                  fontSize: 18,
                  fontWeight: "700",
                  color: "#111827",
                  marginTop: 8,
                  marginBottom: 20,
                }}
              >
                Create Folder
              </Text>

              {/* Folder Name */}
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: "#1f2937",
                  marginBottom: 6,
                }}
              >
                Folder Name
              </Text>
              <TextInput
                style={{
                  backgroundColor: "#f3f4f6",
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  height: 48,
                  fontSize: 14,
                  color: "#111827",
                  borderWidth: folderNameError ? 1 : 0,
                  borderColor: "#ef4444",
                }}
                placeholder="e.g. Adobo Ingredients"
                placeholderTextColor="#9ca3af"
                value={newFolderName}
                onChangeText={(v) => {
                  setNewFolderName(v);
                  if (folderNameError) setFolderNameError("");
                }}
                returnKeyType="done"
                autoFocus
              />
              {folderNameError ? (
                <Text style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}>
                  {folderNameError}
                </Text>
              ) : null}

              {/* Category */}
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: "#1f2937",
                  marginTop: 20,
                  marginBottom: 6,
                }}
              >
                Category
              </Text>

              {/* Category selector */}
              <TouchableOpacity
                onPress={() => {
                  LayoutAnimation.configureNext(
                    LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
                  );
                  setShowCategoryPicker((v) => !v);
                }}
                activeOpacity={0.8}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: "#f3f4f6",
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  height: 48,
                }}
              >
                <MaterialCommunityIcons
                  name={selectedCategory.icon}
                  size={20}
                  color={FOLDER_ICON_COLOR}
                  style={{ marginRight: 10 }}
                />
                <Text style={{ flex: 1, fontSize: 14, color: "#111827" }}>
                  {selectedCategory.label}
                </Text>
                <Ionicons
                  name={showCategoryPicker ? "chevron-up" : "chevron-down"}
                  size={16}
                  color="#9ca3af"
                />
              </TouchableOpacity>

              {/* Inline category list */}
              {showCategoryPicker && (
                <View
                  style={{
                    marginTop: 4,
                    borderRadius: 12,
                    overflow: "hidden",
                    borderWidth: 1,
                    borderColor: "#f3f4f6",
                    backgroundColor: "#ffffff",
                  }}
                >
                  {GROCERY_CATEGORIES.map((cat) => {
                    const isSelected = cat.label === selectedCategory.label;
                    return (
                      <TouchableOpacity
                        key={cat.label}
                        onPress={() => {
                          LayoutAnimation.configureNext(
                            LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
                          );
                          setSelectedCategory(cat);
                          setShowCategoryPicker(false);
                        }}
                        activeOpacity={0.7}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          paddingHorizontal: 16,
                          paddingVertical: 13,
                          backgroundColor: isSelected ? "#f0faf5" : "#ffffff",
                        }}
                      >
                        <MaterialCommunityIcons
                          name={cat.icon}
                          size={18}
                          color={FOLDER_ICON_COLOR}
                          style={{ marginRight: 10 }}
                        />
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 14,
                            color: isSelected ? "#194132" : "#374151",
                            fontWeight: isSelected ? "600" : "400",
                          }}
                        >
                          {cat.label}
                        </Text>
                        {isSelected && (
                          <Ionicons
                            name="checkmark-circle"
                            size={18}
                            color="#194132"
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Create button */}
              <View style={{ alignItems: "center", marginTop: 28 }}>
                <TouchableOpacity
                  onPress={handleConfirmCreateFolder}
                  activeOpacity={0.88}
                  style={{
                    backgroundColor: "#c2622a",
                    borderRadius: 50,
                    height: 48,
                    width: 160,
                    alignItems: "center",
                    justifyContent: "center",
                    elevation: 4,
                    shadowColor: "#c2622a",
                    shadowOffset: { width: 0, height: 3 },
                    shadowOpacity: 0.3,
                    shadowRadius: 6,
                  }}
                >
                  <Text
                    style={{ color: "#ffffff", fontWeight: "700", fontSize: 16 }}
                  >
                    Create
                  </Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
