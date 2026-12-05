import React from "react";
import {
  View,
  TouchableOpacity,
  TextInput,
  FlatList,
  ActivityIndicator,
  Animated,
  Platform } from "react-native";
import Text from "../../components/Text";
import { Ionicons } from "@expo/vector-icons";
import { Recipe } from "../../api/recipesApi";
import { ChipGroup } from "../../components/filters/FilterControls";
import { planLimits } from "../../constants/planLimits";
import { openPlans } from "../../utils/planUpsell";
import { SkeletonList } from "../../components/Skeleton";
import AiDisclaimer from "../../components/AiDisclaimer";

type Props = {
  selectionToastMessage: string;
  selectionToastAnim: Animated.Value;
  onBack: () => void;
  onOpenSelected: () => void;
  selectedCount: number;
  searchQuery: string;
  setSearchQuery: (value: string) => void;
  allFilterTags: string[];
  activeCuisineFilter: string | null;
  setActiveCuisineFilter: (value: string | null) => void;
  recipesLoading: boolean;
  usePantry: boolean;
  displayedRecipes: Recipe[];
  recipesRefreshing: boolean;
  refreshRecipes: () => Promise<void>;
  renderRecipeCard: (recipe: Recipe, isVertical?: boolean) => React.ReactElement;
  onConfirmSelection: () => void;
  headerTitle?: string;
  confirmButtonLabel?: string;
  selectedButtonLabel?: string;
  /** Shown inline under the Meal Plan search bar: no back/title/search box. */
  embedded?: boolean;
  /** The selection tray replaces the "N selected" pill. */
  hideSelectedButton?: boolean;
  /** Extra space at the bottom of the list (e.g. for the selection tray). */
  extraBottomPadding?: number;
  /** Freemium got only the top recipes; shows an upgrade note under the list. */
  resultsLimited?: boolean;
  /** Shows a "For you" chip (dishes matching the user's Interests). */
  forYouAvailable?: boolean;
  forYou?: boolean;
  setForYou?: (value: boolean) => void;
};

export default function MealPlanBrowseMealsScreen({
  selectionToastMessage,
  selectionToastAnim,
  onBack,
  onOpenSelected,
  selectedCount,
  searchQuery,
  setSearchQuery,
  allFilterTags,
  activeCuisineFilter,
  setActiveCuisineFilter,
  recipesLoading,
  usePantry,
  displayedRecipes,
  recipesRefreshing,
  refreshRecipes,
  renderRecipeCard,
  onConfirmSelection,
  headerTitle = "Browse meal",
  confirmButtonLabel = "Add to meal plan",
  selectedButtonLabel,
  embedded = false,
  hideSelectedButton = false,
  extraBottomPadding = 0,
  resultsLimited = false,
  forYouAvailable = false,
  forYou = false,
  setForYou,
}: Props) {
  return (
    <>
      {selectionToastMessage ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: Platform.OS === "ios" ? 12 : 8,
            left: 16,
            right: 16,
            zIndex: 20,
            opacity: selectionToastAnim,
            transform: [
              {
                translateY: selectionToastAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-10, 0],
                }),
              },
              {
                scale: selectionToastAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.98, 1],
                }),
              },
            ],
          }}
        >
          <View
            className="rounded-2xl px-4 py-3"
            style={{
              backgroundColor: "rgba(15, 110, 86, 0.96)",
              shadowColor: "#0F6E56",
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: 0.18,
              shadowRadius: 14,
              elevation: 6,
            }}
          >
            <Text className="text-sm font-semibold text-white text-center">
              {selectionToastMessage}
            </Text>
          </View>
        </Animated.View>
      ) : null}

      {embedded ? (
        selectedCount > 0 && !hideSelectedButton ? (
          <View className="px-5 pt-1 flex-row justify-end bg-white">
            <TouchableOpacity
              onPress={onOpenSelected}
              className="rounded-full px-3 py-2 min-w-[92px] items-center border border-[#BFE7D7] bg-[#E1F5EE]"
              activeOpacity={0.85}
            >
              <Text className="text-[11px] font-semibold text-[#085041]">
                {selectedButtonLabel ?? `${selectedCount} selected`}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null
      ) : (
      <View className="px-6 pt-2 pb-1 bg-white">
        <View className="flex-row items-center mb-4">
          <TouchableOpacity
            onPress={onBack}
            className="w-10 h-10 rounded-full items-center justify-center mr-2"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="arrow-back" size={26} color="#194132" />
          </TouchableOpacity>
          <View className="flex-1">
            <Text className="text-[22px] font-bold text-[#194132]">
              {headerTitle}
            </Text>
          </View>
          {!hideSelectedButton && (
          <TouchableOpacity
            onPress={onOpenSelected}
            className="rounded-full px-3 py-2 min-w-[92px] items-center border border-[#BFE7D7] bg-[#E1F5EE]"
            style={{
              shadowColor: "#0F6E56",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: 0.08,
              shadowRadius: 6,
              elevation: 1,
            }}
            activeOpacity={0.85}
          >
            <Text className="text-[11px] font-semibold text-[#085041]">
              {selectedButtonLabel ?? `${selectedCount} selected`}
            </Text>
          </TouchableOpacity>
          )}
        </View>

        <View
          className="flex-row items-center bg-gray-50 rounded-2xl px-4 border border-gray-200"
          style={{
            minHeight: 44,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.05,
            shadowRadius: 3,
            elevation: 1,
          }}
        >
          <Ionicons name="search-outline" size={20} color="#9ca3af" />
          <TextInput
            placeholder="Search dish, cuisine, region, ingredients, tags..."
            className="flex-1 ml-3 text-[13px] text-gray-800 py-2"
            placeholderTextColor="#9ca3af"
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={18} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>
      </View>
      )}

      {/* Cuisine filter — shared filter chips (components/filters) */}
      <View className="py-3 bg-white">
        <ChipGroup
          scroll
          compact
          contentPadding={24}
          options={[...(forYouAvailable ? ["For you"] : []), "All", ...allFilterTags]}
          value={activeCuisineFilter ?? (forYouAvailable && forYou ? "For you" : "All")}
          onChange={(tag) => {
            if (tag === "For you" || tag === "All") {
              // "For you" = dishes matching your Interests; "All" = every cuisine.
              setForYou?.(tag === "For you");
              setActiveCuisineFilter(null);
            } else {
              setActiveCuisineFilter(tag);
            }
          }}
        />
      </View>

      {recipesLoading ? (
        <View className="flex-1">
          {usePantry && (
            <Text className="text-sm text-gray-400 text-center mt-3">AI is finding meals for you...</Text>
          )}
          <SkeletonList count={8} avatar={72} square />
        </View>
      ) : (
        <FlatList
          data={displayedRecipes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: (embedded ? 150 : 120) + extraBottomPadding }}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => renderRecipeCard(item, true)}
          refreshing={recipesRefreshing}
          onRefresh={refreshRecipes}
          ListFooterComponent={
            <>
            {resultsLimited && displayedRecipes.length > 0 ? (
              <TouchableOpacity
                onPress={() => openPlans("basic")}
                activeOpacity={0.8}
                className="mx-5 mt-2 flex-row items-center rounded-2xl border border-gray-200 px-4 py-3"
                style={{ gap: 8 }}
              >
                <Ionicons name="lock-closed-outline" size={16} color="#194132" />
                <Text className="flex-1 text-[13px] text-gray-500 leading-[18px]">
                  Freemium shows the top {planLimits("free").recipeSearchResults} recipes.{" "}
                  <Text className="font-bold text-[#194132]">Upgrade to browse all</Text>
                </Text>
              </TouchableOpacity>
            ) : null}
            {/* "Use my pantry" lists dishes the AI picked */}
            {usePantry && displayedRecipes.length > 0 && <AiDisclaimer style={{ marginTop: 14 }} />}
            </>
          }
          ListEmptyComponent={
            <View className="items-center justify-center py-20">
              <Ionicons name="search-outline" size={48} color="#d1d5db" />
              <Text className="text-base text-gray-400 mt-4">
                No recipes found
              </Text>
            </View>
          }
        />
      )}

      {selectedCount > 0 && (
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            right: 18,
            bottom: Platform.OS === "ios" ? 28 : 20,
          }}
        >
          <TouchableOpacity
            onPress={onConfirmSelection}
            className="rounded-full px-5 py-3 bg-[#194132]"
            activeOpacity={0.9}
            style={{
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.18,
              shadowRadius: 16,
              elevation: 8,
            }}
          >
            <Text className="text-sm font-bold text-white">
              {confirmButtonLabel}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
}
