import React, { useEffect, useState } from "react";
import {
  View,
  FlatList,
  TouchableOpacity,
  TextInput,
  RefreshControl } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { RecipesStackParamList } from "../../navigation/types";
import { useRecipesStore } from "../../store/recipesStore";
import { Recipe } from "../../api/recipesApi";
import { matchesFoodSearch } from "../../utils/foodSearch";

type RecipeListNavigationProp = NativeStackNavigationProp<
  RecipesStackParamList,
  "RecipeList"
>;

const RecipeListScreen = () => {
  const navigation = useNavigation<RecipeListNavigationProp>();
  const { recipes, fetchRecipes } = useRecipesStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadRecipes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadRecipes = async () => {
    await fetchRecipes({ search: searchQuery });
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadRecipes();
    setRefreshing(false);
  };

  const filteredRecipes = recipes.filter((recipe) => matchesFoodSearch(recipe.title, searchQuery));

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

  const renderRecipe = ({ item }: { item: Recipe }) => (
    <TouchableOpacity
      className="flex-row items-center bg-white rounded-xl p-4 mb-3 shadow-sm"
      onPress={() => navigation.navigate("RecipeDetail", { recipeId: item.id })}
    >
      <View className="flex-1">
        <Text className="text-lg font-semibold text-gray-800 mb-1">
          {item.title}
        </Text>
        <Text className="text-sm text-gray-500 mb-2" numberOfLines={2}>
          {item.description}
        </Text>
        <View className="flex-row items-center">
          <View className="flex-row items-center mr-3">
            <Ionicons name="time-outline" size={14} color="#6b7280" />
            <Text className="text-xs text-gray-500 ml-1">
              {item.prepTime + item.cookTime}m
            </Text>
          </View>
          <View className="flex-row items-center mr-3">
            <Ionicons name="people-outline" size={14} color="#6b7280" />
            <Text className="text-xs text-gray-500 ml-1">{item.servings}</Text>
          </View>
          <View
            className={`px-2 py-0.5 rounded ${getDifficultyColor(item.difficulty ?? '')}`}
          >
            <Text className="text-xs font-semibold capitalize">
              {item.difficulty}
            </Text>
          </View>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={24} color="#9ca3af" />
    </TouchableOpacity>
  );

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View className="px-4 pt-3 pb-2">
        <Text className="text-2xl font-bold text-gray-800">My Recipes</Text>
      </View>

      {/* Search */}
      <View className="flex-row px-4 pb-3 gap-3">
        <View className="flex-1 flex-row items-center bg-gray-100 rounded-lg px-3">
          <Ionicons name="search" size={20} color="#9ca3af" />
          <TextInput
            className="flex-1 py-3 px-2 text-base"
            placeholder="Search recipes..."
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
        <TouchableOpacity
          className="bg-primary-500 w-12 h-12 rounded-lg justify-center items-center"
          onPress={() => navigation.navigate("NewRecipe")}
        >
          <Ionicons name="add" size={24} color="#fff" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredRecipes}
        renderItem={renderRecipe}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        ListEmptyComponent={
          <View className="items-center justify-center py-16">
            <Ionicons name="restaurant-outline" size={64} color="#d1d5db" />
            <Text className="text-lg font-semibold text-gray-400 mt-4 mb-6">
              No recipes found
            </Text>
            <TouchableOpacity
              className="bg-primary-500 px-6 py-3 rounded-lg"
              onPress={() => navigation.navigate("NewRecipe")}
            >
              <Text className="text-white text-base font-semibold">
                Create your first recipe
              </Text>
            </TouchableOpacity>
          </View>
        }
      />
    </SafeAreaView>
  );
};

export default RecipeListScreen;
