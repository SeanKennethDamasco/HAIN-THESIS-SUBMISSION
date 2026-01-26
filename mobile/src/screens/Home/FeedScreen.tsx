import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useRecipesStore } from "../../store/recipesStore";
import { Recipe } from "../../api/recipesApi";

const FeedScreen = () => {
  const navigation = useNavigation();
  const { recipes, fetchRecipes, isLoading } = useRecipesStore();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadRecipes();
  }, []);

  const loadRecipes = async () => {
    await fetchRecipes();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadRecipes();
    setRefreshing(false);
  };

  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty) {
      case "easy":
        return "bg-primary-100";
      case "medium":
        return "bg-orange-100";
      case "hard":
        return "bg-red-100";
      default:
        return "bg-gray-100";
    }
  };

  const renderRecipeCard = ({ item }: { item: Recipe }) => (
    <TouchableOpacity
      className="bg-white rounded-xl mb-4 shadow-md overflow-hidden"
      onPress={() =>
        navigation.navigate("RecipesTab" as never, {
          screen: "RecipeDetail",
          params: { recipeId: item.id },
        } as never)
      }
    >
      {item.image ? (
        <Image
          source={{ uri: item.image }}
          className="w-full h-48 bg-gray-100"
        />
      ) : (
        <View className="w-full h-48 bg-gray-100 justify-center items-center">
          <Ionicons name="restaurant" size={48} color="#9ca3af" />
        </View>
      )}

      <View className="p-4">
        <Text className="text-xl font-semibold text-gray-800 mb-2">
          {item.title}
        </Text>
        <Text className="text-sm text-gray-500 mb-3 leading-5" numberOfLines={2}>
          {item.description}
        </Text>

        <View className="flex-row items-center mb-3">
          <View className="flex-row items-center mr-4">
            <Ionicons name="time-outline" size={16} color="#6b7280" />
            <Text className="text-sm text-gray-500 ml-1">
              {item.prepTime + item.cookTime} min
            </Text>
          </View>

          <View className="flex-row items-center mr-4">
            <Ionicons name="people-outline" size={16} color="#6b7280" />
            <Text className="text-sm text-gray-500 ml-1">
              {item.servings} servings
            </Text>
          </View>

          <View className={`px-2 py-1 rounded ml-auto ${getDifficultyColor(item.difficulty)}`}>
            <Text className="text-xs font-semibold capitalize">
              {item.difficulty}
            </Text>
          </View>
        </View>

        {item.tags && item.tags.length > 0 && (
          <View className="flex-row flex-wrap">
            {item.tags.slice(0, 3).map((tag, index) => (
              <View key={index} className="bg-gray-100 px-3 py-1.5 rounded-2xl mr-2 mb-2">
                <Text className="text-xs text-gray-600">{tag}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="px-4 py-3 border-b border-gray-100">
        <Text className="text-2xl font-bold text-gray-800">Recipe Feed</Text>
        <Text className="text-sm text-gray-500">
          Discover delicious Filipino recipes
        </Text>
      </View>

      <FlatList
        data={recipes}
        renderItem={renderRecipeCard}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16">
            <Ionicons name="restaurant-outline" size={64} color="#d1d5db" />
            <Text className="text-lg font-semibold text-gray-400 mt-4">
              No recipes yet
            </Text>
            <Text className="text-sm text-gray-300 mt-2">
              Check back later for new recipes
            </Text>
          </View>
        }
      />
    </SafeAreaView>
  );
};

export default FeedScreen;
