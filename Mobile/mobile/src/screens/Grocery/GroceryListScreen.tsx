import React, { useState, useRef, useCallback } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  Animated,
  PanResponder,
  StyleSheet,
  LayoutAnimation,
  UIManager,
  Platform,
  Keyboard,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useFocusEffect, useNavigation, NavigationProp } from "@react-navigation/native";
import { RootStackParamList } from "../../navigation/types";
import { GROCERY_CATEGORIES, GroceryCategoryDef, CategoryIcon } from "../../constants/groceryCategories";
import { useGroceryStore, GroceryFolder } from "../../store/groceryStore";
import { hainAlert } from "../../components/hainAlert";
import { ensureGroceryFolderRoom } from "../../utils/planUpsell";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
import { matchesFoodSearch } from "../../utils/foodSearch";
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ─── Constants ───────────────────────────────────────────────────────────────

const FOLDER_ICON_BG = "rgba(194, 98, 42, 0.12)";
const FOLDER_ICON_COLOR = "#c2622a";
const ACTION_BUTTON_WIDTH = 72;
const ACTIONS_WIDTH = ACTION_BUTTON_WIDTH * 2; // edit + delete

// ─── SwipeableFolderCard ─────────────────────────────────────────────────────
// Swipe reveals the edit/delete buttons and STAYS open — it never
// auto-deletes on a full swipe. Deleting only happens via an explicit tap
// on the trash button. Tapping the card while open closes it instead of
// navigating (first tap = close, second tap = navigate).

const SwipeableFolderCard: React.FC<{
  item: GroceryFolder;
  onPress: () => void;
  onDelete: () => void;
  onEdit: () => void;
}> = ({ item, onPress, onDelete, onEdit }) => {
  const translateX = useRef(new Animated.Value(0)).current;
  const isOpenRef = useRef(false);

  const snapTo = (open: boolean) => {
    isOpenRef.current = open;
    Animated.spring(translateX, {
      toValue: open ? -ACTIONS_WIDTH : 0,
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
        const base = isOpenRef.current ? -ACTIONS_WIDTH : 0;
        const next = base + gs.dx;
        translateX.setValue(Math.min(0, Math.max(-ACTIONS_WIDTH, next)));
      },
      onPanResponderRelease: (_e, gs) => {
        const base = isOpenRef.current ? -ACTIONS_WIDTH : 0;
        const current = base + gs.dx;
        snapTo(current < -ACTIONS_WIDTH / 2);
      },
      // Once the swipe has started, don't let the list scroll take it over.
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => snapTo(isOpenRef.current),
    }),
  ).current;

  const handlePress = () => {
    if (isOpenRef.current) {
      snapTo(false);
      return;
    }
    onPress();
  };

  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ borderRadius: 16, overflow: "hidden" }}>
        {/* Action zone (edit + delete) */}
        <View
          style={{
            ...StyleSheet.absoluteFill,
            borderRadius: 16,
            flexDirection: "row",
            alignItems: "stretch",
            justifyContent: "flex-end",
          }}
        >
          <TouchableOpacity
            onPress={() => { snapTo(false); onEdit(); }}
            style={{ backgroundColor: "#194132", width: ACTION_BUTTON_WIDTH, alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name="pencil-outline" size={22} color="#ffffff" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { snapTo(false); onDelete(); }}
            style={{ backgroundColor: "#ef4444", width: ACTION_BUTTON_WIDTH, alignItems: "center", justifyContent: "center", borderTopRightRadius: 16, borderBottomRightRadius: 16 }}
          >
            <Ionicons name="trash-outline" size={22} color="#ffffff" />
          </TouchableOpacity>
        </View>

        {/* Swipeable white card */}
        <Animated.View
          style={{ transform: [{ translateX }] }}
          {...panResponder.panHandlers}
        >
          <TouchableOpacity
            onPress={handlePress}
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
                  backgroundColor: item.imageUrl ? "transparent" : FOLDER_ICON_BG,
                  alignItems: "center",
                  justifyContent: "center",
                  marginRight: 14,
                  overflow: "hidden",
                }}
              >
                {item.imageUrl ? (
                  <Image
                    source={{ uri: item.imageUrl }}
                    style={{ width: 56, height: 56 }}
                    resizeMode="cover"
                  />
                ) : (
                  <CategoryIcon label={item.category} size={30} color={FOLDER_ICON_COLOR} />
                )}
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
  const { folders: groceryFolders, loadFolders, createFolder, deleteFolder, renameFolder } = useGroceryStore();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderNameError, setFolderNameError] = useState("");
  const [renameFolderId, setRenameFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<GroceryCategoryDef>(
    GROCERY_CATEGORIES[0],
  );
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  useFocusEffect(
    useCallback(() => {
      loadFolders();
    }, [])
  );

  const filteredFolders = searchQuery.trim()
    ? groceryFolders.filter((f) => matchesFoodSearch(f.name, searchQuery))
    : groceryFolders;

  const handleDeleteFolder = (id: string) => {
    const folder = groceryFolders.find((f) => f.id === id);
    hainAlert(
      "Delete Folder",
      `Are you sure you want to delete "${folder?.name ?? "this folder"}"? This can't be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => deleteFolder(id) },
      ],
    );
  };

  const handleEditFolder = (id: string, currentName: string) => {
    setRenameFolderId(id);
    setRenameFolderName(currentName);
  };

  const handleConfirmRename = async () => {
    const trimmed = renameFolderName.trim();
    if (!trimmed || !renameFolderId) return;
    await renameFolder(renameFolderId, trimmed);
    setRenameFolderId(null);
    setRenameFolderName("");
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
    if (!ensureGroceryFolderRoom()) return;
    createFolder({
      id: Date.now().toString(),
      name: trimmed,
      category: selectedCategory.label,
      icon: selectedCategory.label,
      source: "manual",
    });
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
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={{ marginRight: 10, padding: 4 }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="arrow-back" size={24} color="#1f2937" />
          </TouchableOpacity>
          <Text
            style={{
              fontSize: 20,
              fontWeight: "800",
              color: "#1f2937",
            }}
          >
            Manage Your Grocery Lists
          </Text>
        </View>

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
          <>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
            <Ionicons name="swap-horizontal" size={13} color="#9ca3af" />
            <Text style={{ fontSize: 12, color: "#9ca3af", marginLeft: 4 }}>
              Swipe left on a folder to rename or delete it
            </Text>
          </View>
          {filteredFolders.map((item) => (
            <SwipeableFolderCard
              key={item.id}
              item={item}
              onPress={() => navigation.navigate("GroceryItem", { folderId: item.id, folderName: item.name, folderCategory: item.category })}
              onDelete={() => handleDeleteFolder(item.id)}
              onEdit={() => handleEditFolder(item.id, item.name)}
            />
          ))}
          </>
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
      <SheetModal
        visible={showCreateFolderModal}
        transparent
        animationType="slide"
        onRequestClose={handleCloseCreateFolder}
        statusBarTranslucent
      >
        {/* Backdrop */}
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={handleCloseCreateFolder}
        />

        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <SheetSlide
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
                <CategoryIcon label={selectedCategory.label} size={20} color={FOLDER_ICON_COLOR} />
                <Text style={{ flex: 1, fontSize: 14, color: "#111827", marginLeft: 10 }}>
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
                        <CategoryIcon label={cat.label} size={18} color={FOLDER_ICON_COLOR} />
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 14,
                            color: isSelected ? "#194132" : "#374151",
                            fontWeight: isSelected ? "600" : "400",
                            marginLeft: 10,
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
          </SheetSlide>
        </KeyboardAvoidingView>
      </SheetModal>

      {/* ─── Rename Folder Modal ─── */}
      <Modal
        visible={renameFolderId !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameFolderId(null)}
        statusBarTranslucent
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "center", alignItems: "center" }}
          activeOpacity={1}
          onPress={() => setRenameFolderId(null)}
        >
          <TouchableOpacity activeOpacity={1} style={{ backgroundColor: "#ffffff", borderRadius: 20, padding: 24, width: "85%", shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 16, elevation: 10 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: "#1f2937", marginBottom: 16 }}>
              Rename Folder
            </Text>
            <TextInput
              style={{ backgroundColor: "#f3f4f6", borderRadius: 12, paddingHorizontal: 16, height: 48, fontSize: 14, color: "#111827" }}
              value={renameFolderName}
              onChangeText={setRenameFolderName}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleConfirmRename}
            />
            <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
              <TouchableOpacity
                onPress={() => setRenameFolderId(null)}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#f3f4f6", alignItems: "center" }}
              >
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#6b7280" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmRename}
                style={{ flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#194132", alignItems: "center" }}
              >
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#ffffff" }}>Save</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}
