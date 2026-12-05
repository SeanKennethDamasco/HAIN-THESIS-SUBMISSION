import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";
import KeyboardAvoidingView from "./KeyboardAvoidingView";
import { useTheme } from "../hooks/useTheme";
import { useGroceryStore, GroceryFolder } from "../store/groceryStore";
import { useGroceryPickerStore } from "../store/groceryPickerStore";
import { ensureGroceryFolderRoom } from "../utils/planUpsell";
import { CategoryIcon } from "../constants/groceryCategories";

const BRAND = "#194132";
const ACCENT = "#CB6A36";

/**
 * "Which grocery folder?" sheet behind addIngredientToGrocery(). Lists the
 * user's folders and lets them make a new one right here when none fits.
 * Mounted once in App.tsx.
 */
export default function GroceryFolderPickerHost() {
  const theme = useTheme();
  const request = useGroceryPickerStore((s) => s.request);
  const close = useGroceryPickerStore((s) => s.close);
  const { folders, isLoadingFolders, loadFolders, createFolder } = useGroceryStore();

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState("");

  const visible = !!request;

  useEffect(() => {
    if (!visible) return;
    setCreating(false);
    setNewName("");
    setError("");
    loadFolders();
  }, [visible, loadFolders]);

  // No folders yet → open straight to "create one".
  useEffect(() => {
    if (visible && !isLoadingFolders && folders.length === 0) setCreating(true);
  }, [visible, isLoadingFolders, folders.length]);

  const choose = (folder: GroceryFolder) => {
    Keyboard.dismiss();
    close(folder);
  };

  const handleCreate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setError("Please enter a folder name");
      return;
    }
    if (folders.some((f) => f.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setError("You already have a folder with this name");
      return;
    }
    if (!ensureGroceryFolderRoom()) return;
    const folder = {
      id: Date.now().toString(),
      name: trimmed,
      category: "No Category",
      icon: "No Category",
      source: "manual" as const,
    };
    await createFolder(folder);
    choose({ ...folder, itemCount: 0 });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => close(null)}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" }}
          onPress={() => close(null)}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: theme.bgCard,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingHorizontal: 20,
              paddingTop: 16,
              paddingBottom: 32,
              maxHeight: "75%",
            }}
          >
            <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: theme.bgMuted, marginBottom: 14 }} />
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.text }}>Add to Grocery List</Text>
            <Text style={{ fontSize: 13, color: theme.textMuted, marginTop: 4, marginBottom: 14 }} numberOfLines={2}>
              Choose a folder for <Text style={{ fontWeight: "700", color: theme.text }}>{request?.itemName}</Text>
            </Text>

            {isLoadingFolders ? (
              <ActivityIndicator color={BRAND} style={{ marginVertical: 24 }} />
            ) : (
              <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
                {folders.map((folder) => (
                  <TouchableOpacity
                    key={folder.id}
                    onPress={() => choose(folder)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      paddingVertical: 12,
                      paddingHorizontal: 12,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: theme.border,
                      marginBottom: 8,
                    }}
                  >
                    <View
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: theme.isDark ? "#3a2a20" : "#FDF1EA",
                        alignItems: "center",
                        justifyContent: "center",
                        marginRight: 12,
                      }}
                    >
                      <CategoryIcon label={folder.icon || folder.category} size={22} color={ACCENT} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: "600", color: theme.text }} numberOfLines={1}>
                        {folder.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: theme.textMuted }}>
                        {folder.itemCount} item{folder.itemCount === 1 ? "" : "s"}
                      </Text>
                    </View>
                    <Ionicons name="add-circle-outline" size={22} color={BRAND} />
                  </TouchableOpacity>
                ))}

                {creating ? (
                  <View style={{ marginTop: 4 }}>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: theme.text, marginBottom: 6 }}>
                      {folders.length === 0 ? "You don't have a folder yet. Name your first one:" : "New folder name"}
                    </Text>
                    <TextInput
                      value={newName}
                      onChangeText={(t) => {
                        setNewName(t);
                        if (error) setError("");
                      }}
                      placeholder="e.g. Weekly Groceries"
                      placeholderTextColor={theme.textFaint}
                      autoFocus
                      maxLength={40}
                      returnKeyType="done"
                      onSubmitEditing={handleCreate}
                      style={{
                        borderWidth: 1,
                        borderColor: error ? "#DC2626" : theme.border,
                        backgroundColor: theme.bgInput,
                        borderRadius: 12,
                        paddingHorizontal: 14,
                        height: 48,
                        color: theme.text,
                        fontSize: 15,
                      }}
                    />
                    {!!error && <Text style={{ color: "#DC2626", fontSize: 12, marginTop: 4 }}>{error}</Text>}
                    <TouchableOpacity
                      onPress={handleCreate}
                      style={{ backgroundColor: BRAND, borderRadius: 12, paddingVertical: 14, alignItems: "center", marginTop: 12 }}
                    >
                      <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Create Folder & Add</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => setCreating(true)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingVertical: 12,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderStyle: "dashed",
                      borderColor: ACCENT,
                      marginTop: 4,
                    }}
                  >
                    <Ionicons name="folder-open-outline" size={18} color={ACCENT} />
                    <Text style={{ color: ACCENT, fontWeight: "600", marginLeft: 8 }}>Create new folder</Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}

            <TouchableOpacity onPress={() => close(null)} style={{ alignItems: "center", paddingVertical: 14, marginTop: 6 }}>
              <Text style={{ color: theme.textMuted, fontWeight: "600" }}>Cancel</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
