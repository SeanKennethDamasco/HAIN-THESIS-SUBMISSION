import React from "react";
import { View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  MainTabParamList,
  // HomeStackParamList,
  // RecipesStackParamList,
  ProfileStackParamList,
} from "./types";
import CustomTabBar from "../components/CustomTabBar";

// Import screens
import FeedScreen from "../screens/Home/FeedScreen";
import PantryTabScreen from "../screens/Pantry/PantryTabScreen";
// import RecipeListScreen from "../screens/Recipes/RecipeListScreen";
// import RecipeDetailScreen from "../screens/Recipes/RecipeDetailScreen";
// import NewRecipeScreen from "../screens/Recipes/NewRecipeScreen";
import MealPlanScreen from "../screens/MealPlan/MealPlanScreen";
import ProfileScreen from "../screens/Profile/ProfileScreen";
import SettingsScreen from "../screens/Profile/SettingsScreen";
import AddScreen from "../screens/Add/AddScreen";
import UpdateProfile from "../screens/Profile/UpdateProfileScreen";
import FoodPreference from "../screens/Profile/FoodPreference";
import AccountProfileSettings from "../screens/Profile/AccountProfileSettings";
import ChangePasswordScreen from "../screens/Profile/ChangePasswordScreen";

const Tab = createBottomTabNavigator<MainTabParamList>();
// const RecipesStack = createNativeStackNavigator<RecipesStackParamList>();
const ProfileStack = createNativeStackNavigator<ProfileStackParamList>();

// Recipes Stack Navigator
// const RecipesStackNavigator = () => {
//   return (
//     <RecipesStack.Navigator>
//       <RecipesStack.Screen
//         name="RecipeList"
//         component={RecipeListScreen}
//         options={{ headerShown: false }}
//       />
//       <RecipesStack.Screen
//         name="RecipeDetail"
//         component={RecipeDetailScreen}
//         options={{ title: "Recipe Details" }}
//       />
//       <RecipesStack.Screen
//         name="NewRecipe"
//         component={NewRecipeScreen}
//         options={{ title: "New Recipe", presentation: "modal" }}
//       />
//     </RecipesStack.Navigator>
//   );
// };

// Profile Stack Navigator
const ProfileStackNavigator = () => {
  return (
    <ProfileStack.Navigator>
      <ProfileStack.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: "Settings" }}
      />

      <ProfileStack.Screen
        name="Update"
        component={UpdateProfile}
        options={{ headerShown: false }}
      />

      <ProfileStack.Screen
        name="FoodPreference"
        component={FoodPreference}
        options={{ title: "Food Preference" }}
      />

      <ProfileStack.Screen
        name="AccountProfile"
        component={AccountProfileSettings}
        options={{ title: "Account" }}
      />
      <ProfileStack.Screen
        name="ChangePassword"
        component={ChangePasswordScreen}
        options={{ headerShown: false }}
      />
    </ProfileStack.Navigator>
  );
};

// Main Tab Navigator
export const MainNavigator = () => {
  return (
    <View style={{ flex: 1 }}>
      <Tab.Navigator
        tabBar={(props) => <CustomTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          tabBarShowLabel: false,
          tabBarStyle: {
            position: "absolute",
            borderTopWidth: 0,
            elevation: 0,
            backgroundColor: "transparent",
          },
        }}
      >
        <Tab.Screen
          name="FeedTab"
          component={FeedScreen}
          options={{ tabBarLabel: "Feed" }}
        />
        <Tab.Screen
          name="RecipesTab"
          component={PantryTabScreen}
          options={{ tabBarLabel: "Pantry" }}
        />
        <Tab.Screen
          name="AddTab"
          component={AddScreen}
          options={{ tabBarLabel: "Add" }}
        />
        <Tab.Screen
          name="MealPlanTab"
          component={MealPlanScreen}
          options={{ tabBarLabel: "Meal Plan" }}
        />
        <Tab.Screen
          name="ProfileTab"
          component={ProfileStackNavigator}
          options={{ tabBarLabel: "Profile" }}
        />
      </Tab.Navigator>
    </View>
  );
};

export default MainNavigator;
