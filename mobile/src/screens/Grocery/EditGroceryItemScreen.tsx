import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StatusBar,
  Platform,
  Modal,
  KeyboardAvoidingView,
  Keyboard,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { MaterialCommunityIcons } from "@expo/vector-icons";

// ─── Types ────────────────────────────────────────────────────────────────────

type Tab = "My Pantry" | "Meals" | "Grocery List";

type GroceryFolder = {
  id: string;
  name: string;
  itemCount: number;
};

type FolderIconConfig = {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
  bg: string;
  color: string;
};

// ─── Mock Data ────────────────────────────────────────────────────────────────

const MOCK_FOLDERS: GroceryFolder[] = [
  { id: "1", name: "Pork Adobo", itemCount: 15 },
  { id: "2", name: "Menudo", itemCount: 8 },
  { id: "3", name: "Meat", itemCount: 33 },
  { id: "4", name: "Vegetables", itemCount: 12 },
];

const FOLDER_ICONS: Record<string, FolderIconConfig> = {
  "Pork Adobo":  { icon: "silverware-fork-knife", bg: "#3b2a1a", color: "#e07b39" },
  "Menudo":      { icon: "silverware-fork-knife", bg: "#3b2a1a", color: "#e07b39" },
  "Meat":        { icon: "food-steak",             bg: "#3b1a1a", color: "#e05555" },
  "Vegetables":  { icon: "leaf",                   bg: "#1a3b1a", color: "#4caf50" },
};

const DEFAULT_ICON_CONFIG: FolderIconConfig = {
  icon: "folder-outline",
  bg: "#2a2a3b",
  color: "#7c83f5",
};

function getIconConfig(name: string): FolderIconConfig {
  return FOLDER_ICONS[name] ?? DEFAULT_ICON_CONFIG;
}

// ─── Bottom Nav ───────────────────────────────────────────────────────────────

type NavItem = {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  activeIcon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
};

const NAV_ITEMS: NavItem[] = [
  { icon: "list-outline",       activeIcon: "list",          label: "pantry" },
  { icon: "bookmark-outline",   activeIcon: "bookmark",      label: "meals" },
  { icon: "clipboard-outline",  activeIcon: "clipboard",     label: "grocery" },
  { icon: "person-outline",     activeIcon: "person",        label: "profile" },
];

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function GroceryFolderListScreen() {
  const [activeTab, setActiveTab] = useState<Tab>("Grocery List");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeNav, setActiveNav] = useState("grocery");

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderNameError, setFolderNameError] = useState("");

  const tabs: Tab[] = ["My Pantry", "Meals", "Grocery List"];

  const filtered = MOCK_FOLDERS.filter((f) =>
    f.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleFolderPress = (id: string) => {
    console.log("folder pressed:", id);
  };

  const handleCreateFolder = () => {
    setFolderName("");
    setFolderNameError("");
    setModalVisible(true);
  };

  const handleModalClose = () => {
    Keyboard.dismiss();
    setModalVisible(false);
    setFolderName("");
    setFolderNameError("");
  };

  const handleConfirmCreate = () => {
    const trimmed = folderName.trim();
    if (!trimmed) {
      setFolderNameError("Please enter a folder name");
      return;
    }
    console.log("create folder:", trimmed);
    handleModalClose();
  };

  return (
    <View className="flex-1" style={{ backgroundColor: "#1a1a1a" }}>
      <StatusBar barStyle="light-content" backgroundColor="#1a1a1a" />
      <SafeAreaView className="flex-1" edges={["top"]}>

        {/* ── Header ── */}
        <View className="flex-row items-center px-4 pt-3 pb-2 gap-3">
          {/* Search bar */}
          <View
            className="flex-1 flex-row items-center rounded-2xl px-4 h-12"
            style={{ backgroundColor: "#2a2a2a" }}
          >
            <Ionicons name="search" size={18} color="#6b7280" />
            <TextInput
              className="flex-1 ml-2 text-sm text-white"
              placeholder="Search items"
              placeholderTextColor="#6b7280"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <Ionicons name="close-circle" size={16} color="#6b7280" />
              </TouchableOpacity>
            )}
          </View>

          {/* Filter button */}
          <TouchableOpacity
            className="w-12 h-12 rounded-2xl items-center justify-center"
            style={{ backgroundColor: "#194132" }}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="tune-variant" size={22} color="white" />
          </TouchableOpacity>
        </View>

        {/* ── Tab Switcher ── */}
        <View
          className="flex-row mx-4 mt-1 mb-4 rounded-2xl p-1"
          style={{ backgroundColor: "#2a2a2a" }}
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab;
            return (
              <TouchableOpacity
                key={tab}
                onPress={() => setActiveTab(tab)}
                className="flex-1 py-2 rounded-xl items-center justify-center"
                style={isActive ? { backgroundColor: "#194132" } : undefined}
                activeOpacity={0.8}
              >
                <Text
                  className="text-sm font-semibold"
                  style={{ color: isActive ? "#ffffff" : "#9ca3af" }}
                >
                  {tab}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── Folder List ── */}
        {activeTab === "Grocery List" ? (
          filtered.length === 0 ? (
            /* Empty state */
            <View className="flex-1 items-center justify-center px-8">
              <MaterialCommunityIcons
                name="ghost-outline"
                size={72}
                color="#374151"
              />
              <Text className="text-xl font-bold text-white mt-4 mb-2">
                No grocery lists yet
              </Text>
              <Text className="text-sm text-gray-500 text-center">
                Tap + to create your first list
              </Text>
            </View>
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120 }}
              showsVerticalScrollIndicator={false}
              ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
              renderItem={({ item }) => {
                const cfg = getIconConfig(item.name);
                return (
                  <TouchableOpacity
                    onPress={() => handleFolderPress(item.id)}
                    activeOpacity={0.85}
                    className="flex-row items-center rounded-2xl px-4 py-4"
                    style={{ backgroundColor: "#242424" }}
                  >
                    {/* Icon */}
                    <View
                      className="w-12 h-12 rounded-full items-center justify-center mr-4"
                      style={{ backgroundColor: cfg.bg }}
                    >
                      <MaterialCommunityIcons
                        name={cfg.icon}
                        size={24}
                        color={cfg.color}
                      />
                    </View>

                    {/* Text */}
                    <View className="flex-1">
                      <Text className="text-base font-bold text-white">
                        {item.name}
                      </Text>
                      <Text className="text-xs mt-0.5" style={{ color: "#9ca3af" }}>
                        {item.itemCount} {item.itemCount === 1 ? "item" : "items"}
                      </Text>
                    </View>

                    {/* Chevron */}
                    <Ionicons name="chevron-forward" size={18} color="#4b5563" />
                  </TouchableOpacity>
                );
              }}
            />
          )
        ) : (
          /* Placeholder for other tabs */
          <View className="flex-1 items-center justify-center">
            <MaterialCommunityIcons name="hammer-wrench" size={48} color="#374151" />
            <Text className="text-base font-semibold text-gray-600 mt-3">
              {activeTab} coming soon
            </Text>
          </View>
        )}
      </SafeAreaView>

      {/* ── Floating "+" Button ── */}
      <TouchableOpacity
        onPress={handleCreateFolder}
        activeOpacity={0.9}
        className="absolute w-14 h-14 rounded-full items-center justify-center"
        style={{
          bottom: 80,
          alignSelf: "center",
          left: "50%",
          marginLeft: -28,
          backgroundColor: "#f97316",
          elevation: 6,
          shadowColor: "#f97316",
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.45,
          shadowRadius: 8,
        }}
      >
        <Ionicons name="add" size={30} color="white" />
      </TouchableOpacity>

      {/* ── Bottom Nav Bar ── */}
      <View
        className="absolute bottom-0 left-0 right-0 flex-row"
        style={{
          backgroundColor: "#111111",
          paddingBottom: Platform.OS === "ios" ? 24 : 12,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: "#2a2a2a",
        }}
      >
        {NAV_ITEMS.map((nav) => {
          const isActive = activeNav === nav.label;
          return (
            <TouchableOpacity
              key={nav.label}
              onPress={() => setActiveNav(nav.label)}
              className="flex-1 items-center justify-center"
              activeOpacity={0.7}
            >
              <Ionicons
                name={isActive ? nav.activeIcon : nav.icon}
                size={24}
                color={isActive ? "#4caf50" : "#4b5563"}
              />
            </TouchableOpacity>
          );
        })}
      </View>

      {/* ── Create Folder Modal ── */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={handleModalClose}
        statusBarTranslucent
      >
        {/* Backdrop */}
        <TouchableOpacity
          className="flex-1"
          style={{ backgroundColor: "rgba(0,0,0,0.55)" }}
          activeOpacity={1}
          onPress={handleModalClose}
        />

        {/* Sheet */}
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View
            className="rounded-t-3xl px-6 pt-3 pb-8"
            style={{ backgroundColor: "#ffffff" }}
          >
            {/* Drag handle */}
            <View className="items-center mb-5">
              <View
                className="rounded-full"
                style={{ width: 40, height: 4, backgroundColor: "#d1d5db" }}
              />
            </View>

            {/* Title */}
            <Text
              className="text-center text-lg font-bold mb-6"
              style={{ color: "#111827" }}
            >
              Create Folder
            </Text>

            {/* Input */}
            <Text className="text-sm font-semibold mb-1" style={{ color: "#374151" }}>
              Folder Name
            </Text>
            <TextInput
              className="rounded-xl px-4 h-12 text-sm"
              style={{
                backgroundColor: "#f3f4f6",
                color: "#111827",
                borderWidth: folderNameError ? 1 : 0,
                borderColor: folderNameError ? "#ef4444" : "transparent",
              }}
              placeholder="e.g. Vegetables"
              placeholderTextColor="#9ca3af"
              value={folderName}
              onChangeText={(v) => {
                setFolderName(v);
                if (folderNameError) setFolderNameError("");
              }}
              returnKeyType="done"
              onSubmitEditing={handleConfirmCreate}
              autoFocus
            />
            {folderNameError ? (
              <Text className="text-xs mt-1" style={{ color: "#ef4444" }}>
                {folderNameError}
              </Text>
            ) : null}

            {/* Create button */}
            <TouchableOpacity
              onPress={handleConfirmCreate}
              activeOpacity={0.88}
              className="rounded-full items-center justify-center mt-6 h-13"
              style={{
                backgroundColor: "#f97316",
                height: 52,
                shadowColor: "#f97316",
                shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.35,
                shadowRadius: 6,
                elevation: 4,
              }}
            >
              <Text className="text-white font-bold text-base">Create</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
