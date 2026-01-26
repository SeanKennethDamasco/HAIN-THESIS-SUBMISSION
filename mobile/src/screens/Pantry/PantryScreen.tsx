import React, { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, RefreshControl } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { usePantryStore } from "../../store/pantryStore";
import { PantryItem } from "../../api/pantryApi";

const PantryScreen = () => {
  const navigation = useNavigation();
  const { items, fetchItems, deleteItem, isLoading } = usePantryStore();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadItems();
  }, []);

  const loadItems = async () => {
    await fetchItems();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadItems();
    setRefreshing(false);
  };

  const handleDelete = async (id: string) => {
    await deleteItem(id);
  };

  const getExpiryStatus = (expiryDate?: string) => {
    if (!expiryDate) return null;
    const days = Math.floor(
      (new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    );
    if (days < 0) return { text: "Expired", color: "bg-red-500" };
    if (days <= 3) return { text: `${days}d left`, color: "bg-amber-500" };
    if (days <= 7) return { text: `${days}d left`, color: "bg-yellow-500" };
    return null;
  };

  const openPantryItem = (id?: string) => {
    navigation
      .getParent()
      ?.navigate("PantryItem" as never, (id ? { itemId: id } : {}) as never);
  };

  const renderItem = ({ item }: { item: PantryItem }) => {
    const expiryStatus = getExpiryStatus(item.expiryDate);

    return (
      <TouchableOpacity
        className="flex-row items-center bg-white rounded-xl p-4 mb-3 shadow-sm"
        onPress={() => openPantryItem(item.id)}
      >
        <View className="flex-1">
          <View className="flex-row items-center mb-2">
            <Text className="text-lg font-semibold text-gray-800 flex-1">
              {item.name}
            </Text>
            {expiryStatus && (
              <View className={`px-2 py-1 rounded ${expiryStatus.color}`}>
                <Text className="text-xs text-white font-semibold">
                  {expiryStatus.text}
                </Text>
              </View>
            )}
          </View>
          <View className="flex-row items-center flex-wrap">
            <Text className="text-sm text-gray-500 mr-2">
              {item.quantity} {item.unit}
            </Text>
            <Text className="text-sm text-gray-500 mr-2">• {item.category}</Text>
            {item.location && (
              <Text className="text-sm text-gray-500">• {item.location}</Text>
            )}
          </View>
        </View>
        <TouchableOpacity onPress={() => handleDelete(item.id)}>
          <Ionicons name="trash-outline" size={20} color="#ef4444" />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <View className="flex-1 bg-white">
      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16">
            <Ionicons name="cube-outline" size={64} color="#d1d5db" />
            <Text className="text-lg font-semibold text-gray-400 mt-4 mb-6">
              Your pantry is empty
            </Text>
            <TouchableOpacity
              className="bg-primary-500 px-6 py-3 rounded-lg"
              onPress={() => openPantryItem()}
            >
              <Text className="text-white text-base font-semibold">
                Add your first item
              </Text>
            </TouchableOpacity>
          </View>
        }
      />

      <TouchableOpacity
        className="absolute right-5 bottom-5 w-14 h-14 rounded-full bg-primary-500 justify-center items-center shadow-lg"
        onPress={() => openPantryItem()}
      >
        <Ionicons name="add" size={28} color="#fff" />
      </TouchableOpacity>
    </View>
  );
};

export default PantryScreen;
