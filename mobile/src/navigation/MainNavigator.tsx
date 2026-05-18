import React from "react";
import { View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import {
  MainTabParamList,
  FeedStackParamList,
  MealPlanStackParamList,
  // HomeStackParamList,
  // RecipesStackParamList,
  ProfileStackParamList,
} from "./types";
import CustomTabBar from "../components/CustomTabBar";

// Import screens
import FeedScreen from "../screens/Home/FeedScreen";
import NotificationsScreen from "../screens/Home/NotificationsScreen";
import CreatePostScreen from "../screens/Home/CreatePostScreen";
import CookingAssistantScreen from "../screens/AI/CookingAssistantScreen";
import PostFeedScreen from "../screens/Home/PostFeedScreen";
import OfficialRecipeDetailScreen from "../screens/Home/OfficialRecipeDetailScreen";
import RecipeDetailScreen from "../screens/Home/RecipeDetailScreen";
import SearchScreen from "../screens/Home/SearchScreen";
import SearchAllPostsScreen from "../screens/Home/SearchAllPostsScreen";
import SearchAllHainScreen from "../screens/Home/SearchAllHainScreen";
import PantryTabScreen from "../screens/Pantry/PantryTabScreen";
// import RecipeListScreen from "../screens/Recipes/RecipeListScreen";
// import RecipeDetailScreen from "../screens/Recipes/RecipeDetailScreen";
// import NewRecipeScreen from "../screens/Recipes/NewRecipeScreen";
import MealPlanScreen from "../screens/MealPlan/MealPlanScreen";
import MealPlanPlannerRouteScreen from "../screens/MealPlan/MealPlanPlannerRouteScreen";
import MealPlanAssignRouteScreen from "../screens/MealPlan/MealPlanAssignRouteScreen";
import MealPlanCalendarScreen from "../screens/MealPlan/MealPlanCalendarScreen";
import MealPlanPlansScreen from "../screens/MealPlan/MealPlanPlansScreen";
import MealPlanPlanDetailScreen from "../screens/MealPlan/MealPlanPlanDetailScreen";
import FoodLogScreen from "../screens/MealPlan/FoodLogScreen";
import FoodLogHistoryScreen from "../screens/MealPlan/FoodLogHistoryScreen";
import FoodLogRecordScreen from "../screens/MealPlan/FoodLogRecordScreen";
import BrowseRecipeScreen from "../screens/MealPlan/BrowseRecipeScreen";
import ProfileScreen from "../screens/Profile/ProfileScreen";
import UserProfileScreen from "../screens/Profile/UserProfileScreen";
import SettingsScreen from "../screens/Profile/SettingsScreen";
import UpdateProfile from "../screens/Profile/UpdateProfileScreen";
import InterestsScreen from "../screens/Profile/InterestsScreen";
import FoodRestrictions from "../screens/Profile/FoodRestrictions";
import AllergensScreen from "../screens/Profile/AllergensScreen";
import DislikedFoodsScreen from "../screens/Profile/DislikedFoodsScreen";
import AccountProfileSettings from "../screens/Profile/AccountProfileSettings";
import ChangePasswordScreen from "../screens/Profile/ChangePasswordScreen";
import DeleteAccountScreen from "../screens/Profile/DeleteAccountScreen";
import DietaryChoicesScreen from "../screens/Profile/DietaryChoicesScreen";
import HelpSupportScreen from "../screens/Profile/HelpSupportScreen";
import PaymentSettingsScreen from "../screens/Profile/PaymentSettingsScreen";
import SubscriptionsScreen from "../screens/Profile/SubscriptionsScreen";
import HainPlanScreen from "../screens/Profile/HainPlanScreen";
import AddPaymentMethodScreen from "../screens/Profile/AddPaymentMethodScreen";
import GCashPaymentScreen from "../screens/Profile/GCashPaymentScreen";
import TermsAndPrivacyScreen, {
  TermsOfServiceScreen,
  PrivacyPolicyScreen,
} from "../screens/Profile/TermsAndPrivacyScreen";
import FollowersFollowingScreen from "../screens/Profile/FollowersFollowingScreen";
import AddScreen from "../screens/Add/AddScreen";

const Tab = createBottomTabNavigator<MainTabParamList>();
const FeedStack = createNativeStackNavigator<FeedStackParamList>();
const MealPlanStack = createNativeStackNavigator<MealPlanStackParamList>();
// const RecipesStack = createNativeStackNavigator<RecipesStackParamList>();
const ProfileStack = createNativeStackNavigator<ProfileStackParamList>();
const EmptyScreen = () => null;

const FeedStackNavigator = () => (
  <FeedStack.Navigator>
    <FeedStack.Screen name="Feed" component={FeedScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="Search" component={SearchScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="Notifications" component={NotificationsScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="CreatePost" component={CreatePostScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="UserProfile" component={UserProfileScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="FollowersFollowing" component={FollowersFollowingScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="PostFeed" component={PostFeedScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="OfficialRecipeDetail" component={OfficialRecipeDetailScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="RecipeDetail" component={RecipeDetailScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="CookingAssistant" component={CookingAssistantScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="SearchAllPosts" component={SearchAllPostsScreen} options={{ headerShown: false }} />
    <FeedStack.Screen name="SearchAllHain" component={SearchAllHainScreen} options={{ headerShown: false }} />
  </FeedStack.Navigator>
);

const MealPlanStackNavigator = () => (
  <MealPlanStack.Navigator screenOptions={{ headerShown: false }}>
    <MealPlanStack.Screen name="MealPlanHome" component={MealPlanScreen} />
    <MealPlanStack.Screen name="MealPlanPlanner" component={MealPlanPlannerRouteScreen} />
    <MealPlanStack.Screen name="MealPlanAssign" component={MealPlanAssignRouteScreen} />
    <MealPlanStack.Screen name="MealPlanCalendar" component={MealPlanCalendarScreen} />
    <MealPlanStack.Screen name="MealPlanPlans" component={MealPlanPlansScreen} />
    <MealPlanStack.Screen name="MealPlanPlanDetail" component={MealPlanPlanDetailScreen} />
    <MealPlanStack.Screen name="FoodLog" component={FoodLogScreen} />
    <MealPlanStack.Screen name="FoodLogHistory" component={FoodLogHistoryScreen} />
    <MealPlanStack.Screen name="FoodLogRecord" component={FoodLogRecordScreen} />
    <MealPlanStack.Screen name="BrowseRecipe" component={BrowseRecipeScreen} />
  </MealPlanStack.Navigator>
);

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
      <ProfileStack.Screen name="RecipeDetail" component={RecipeDetailScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="CreatePost" component={CreatePostScreen} options={{ headerShown: false }} />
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
        name="Interests"
        component={InterestsScreen}
        options={{ headerShown: false }}
      />

      <ProfileStack.Screen
        name="FoodRestrictions"
        component={FoodRestrictions}
        options={{ headerShown: false }}
      />

      <ProfileStack.Screen
        name="AllergensScreen"
        component={AllergensScreen}
        options={{ headerShown: false }}
      />

      <ProfileStack.Screen
        name="DislikedFoodsScreen"
        component={DislikedFoodsScreen}
        options={{ headerShown: false }}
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
      <ProfileStack.Screen
        name="DeleteAccount"
        component={DeleteAccountScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="DietaryChoices"
        component={DietaryChoicesScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="HelpSupport"
        component={HelpSupportScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="PaymentSettings"
        component={PaymentSettingsScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="Subscriptions"
        component={SubscriptionsScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="HainPlan"
        component={HainPlanScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="AddPaymentMethod"
        component={AddPaymentMethodScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="GCashPayment"
        component={GCashPaymentScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="TermsAndPrivacy"
        component={TermsAndPrivacyScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="TermsOfServiceScreen"
        component={TermsOfServiceScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen
        name="PrivacyPolicyScreen"
        component={PrivacyPolicyScreen}
        options={{ headerShown: false }}
      />
      <ProfileStack.Screen name="FollowersFollowing" component={FollowersFollowingScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="UserProfile" component={UserProfileScreen} options={{ headerShown: false }} />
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
          component={FeedStackNavigator}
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
          component={MealPlanStackNavigator}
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
