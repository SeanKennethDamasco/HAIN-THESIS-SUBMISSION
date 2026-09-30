import React, { useState } from "react";
import {
  View,
  TouchableOpacity,
  Dimensions,
  Platform,
  Modal,
  Pressable,
} from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import { MaterialTopTabBarProps } from "@react-navigation/material-top-tabs";
import { MaterialIcons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthStore } from "../store/authStore";
import { useFabStore } from "../store/fabStore";
import { useFeedRefreshStore } from "../store/feedRefreshStore";
import { useUIStore } from "../store/uiStore";
import { rootNavigationRef } from "../navigation/RootNavigator";

const { width } = Dimensions.get("window");

const TAB_BAR_HEIGHT = 40;
const CURVE_DEPTH = 24;
const FAB_SIZE = 54;
const ACTION_SIZE = 64;

type MaterialIconName = React.ComponentProps<typeof MaterialIcons>["name"];

const getIcon = (
  routeName: string,
  focused: boolean
): { icon: MaterialIconName; label: string } => {
  const map: Record<
    string,
    {
      activeIcon: MaterialIconName;
      inactiveIcon: MaterialIconName;
      label: string;
    }
  > = {
    FeedTab: {
      activeIcon: "newspaper",
      inactiveIcon: "newspaper",
      label: "Feed",
    },
    RecipesTab: {
      activeIcon: "restaurant-menu",
      inactiveIcon: "restaurant-menu",
      label: "Pantry",
    },
    MealPlanTab: {
      activeIcon: "event-note",
      inactiveIcon: "event-note",
      label: "Plan",
    },
    ProfileTab: {
      activeIcon: "person",
      inactiveIcon: "person-outline",
      label: "Profile",
    },
  };
  const item = map[routeName];
  return item
    ? { icon: focused ? item.activeIcon : item.inactiveIcon, label: item.label }
    : { icon: "home", label: "" };
};

// Full-screen flows where the tab bar would cover the screen's own buttons
// (e.g. Create Post's Back / Next / Share bar).
const HIDE_NESTED_ROUTES = new Set(["RecipeDetail", "CookingAssistant", "OfficialRecipeDetail", "Search", "SearchAllPosts", "SearchAllHain", "CreatePost"]);

const CustomTabBar = ({
  state,
  descriptors,
  navigation,
}: MaterialTopTabBarProps) => {
  const [isFabMenuOpen, setIsFabMenuOpen] = useState(false);
  const profileImageUrl = useAuthStore((store) => store.user?.profile_image_url);
  const insets = useSafeAreaInsets();
  const activeRoute = state.routes[state.index];
  const activeTabName = activeRoute?.name;
  const isProfileSubScreen =
    activeRoute?.name === "ProfileTab" &&
    activeRoute?.state?.index !== undefined &&
    (activeRoute.state.index as number) > 0;
  const activeNestedRoute =
    activeRoute?.state?.routes?.[(activeRoute.state.index as number) || 0];
  const activeNestedRouteName = activeNestedRoute?.name;
  const isMealPlanSubScreen =
    activeRoute?.name === "MealPlanTab" &&
    (activeNestedRouteName === "MealPlanPlanner" ||
      activeNestedRouteName === "MealPlanAssign" ||
      activeNestedRouteName === "MealPlanPlans" ||
      activeNestedRouteName === "MealPlanPlanDetail" ||
      activeNestedRouteName === "FoodLog" ||
      activeNestedRouteName === "FoodLogHistory" ||
      activeNestedRouteName === "FoodLogRecord" ||
      activeNestedRouteName === "BrowseRecipe");
  const isNotificationsScreen =
    activeRoute?.name === "FeedTab" &&
    activeNestedRouteName === "Notifications";
  // Set by full-screen overlays (e.g. the Android media viewer) and a few
  // screens that need the whole height.
  const isTabBarHidden = useUIStore((s) => s.isTabBarHidden);
  const hideForNotificationDetail =
    activeRoute?.name === "FeedTab" &&
    activeNestedRouteName === "PostFeed" &&
    Boolean((activeNestedRoute?.params as any)?.hideTabBar || (activeNestedRoute?.params as any)?.fromNotification);

  if (isTabBarHidden || isProfileSubScreen || isMealPlanSubScreen || isNotificationsScreen || HIDE_NESTED_ROUTES.has(activeNestedRouteName ?? "") || hideForNotificationDetail) return null;

  const tabRoutes = state.routes;

  // Flat top, curve only around the FAB notch
  const curveWidth = 110;
  const startX = (width - curveWidth) / 2;
  const endX = (width + curveWidth) / 2;

  const path = `
    M0,0
    L${startX},0
    Q${startX + 12},0 ${startX + 22},${CURVE_DEPTH}
    Q${width / 2},${CURVE_DEPTH + 44} ${endX - 22},${CURVE_DEPTH}
    Q${endX - 12},0 ${endX},0
    L${width},0
    L${width},${TAB_BAR_HEIGHT + CURVE_DEPTH + 40}
    L0,${TAB_BAR_HEIGHT + CURVE_DEPTH + 40}
    Z
  `;

  const bottomPadding = Platform.OS === "ios" ? 24 : Math.max(insets.bottom + 16, 28);
  const totalHeight = TAB_BAR_HEIGHT + CURVE_DEPTH + bottomPadding;

  const renderTab = (route: (typeof tabRoutes)[0]) => {
    const focused =
      state.index === state.routes.findIndex((r) => r.name === route.name);
    const { icon, label } = getIcon(route.name, focused);
    const color = focused ? "#CD6C37" : "#fff";
    const isProfileTab = route.name === "ProfileTab";

    return (
      <TouchableOpacity
        key={route.key}
        onPress={() => {
          // Reload only when re-tapping Feed while already on it — switching
          // to Feed from another tab keeps the posts as they were.
          if (route.name === "FeedTab" && focused) {
            useFeedRefreshStore.getState().fire();
          }
          navigation.navigate(route.name);
        }}
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingTop: CURVE_DEPTH + 6,
          paddingBottom: bottomPadding,
        }}
        activeOpacity={0.7}
      >
        {isProfileTab && profileImageUrl ? (
          <View
            style={{
              width: 26,
              height: 26,
              borderRadius: 13,
              overflow: "hidden",
              borderWidth: focused ? 2 : 1,
              borderColor: color,
            }}
          >
            <Image
              source={{ uri: profileImageUrl }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="cover"
            />
          </View>
        ) : (
          <MaterialIcons name={icon} size={26} color={color} />
        )}
        <Text
          style={{
            color,
            fontSize: 10,
            fontWeight: focused ? "700" : "500",
            marginTop: 2,
            marginBottom: 6,
          }}
        >
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <>
      <Modal
        visible={isFabMenuOpen && activeTabName === "FeedTab"}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setIsFabMenuOpen(false)}
      >
        <View style={{ flex: 1 }}>
          <Pressable
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }}
            onPress={() => setIsFabMenuOpen(false)}
          />
          <View
            pointerEvents="box-none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: totalHeight + 10,
              alignItems: "center",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <ActionButton
                icon="edit"
                label="Create Post"
                backgroundColor="#194132"
                iconColor="#ffffff"
                labelColor="#ffffff"
                onPress={() => {
                  setIsFabMenuOpen(false);
                  (navigation as any).navigate("FeedTab", { screen: "CreatePost" });
                }}
              />
              <ActionButton
                icon="auto-awesome"
                label="AI Chef"
                backgroundColor="#E8763A"
                iconColor="#ffffff"
                labelColor="#ffffff"
                onPress={() => {
                  setIsFabMenuOpen(false);
                  rootNavigationRef.current?.navigate("InoAssistant" as never);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      <View
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          height: totalHeight,
        }}
      >
        <Svg
          width={width}
          height={totalHeight}
          style={{ position: "absolute", top: 0, left: 0 }}
        >
          <Path d={path} fill="#194132" />
        </Svg>

        <View
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            flexDirection: "row",
            alignItems: "stretch",
          }}
        >
          {tabRoutes.slice(0, 2).map(renderTab)}
          <View style={{ width: FAB_SIZE + 16 }} />
          {tabRoutes.slice(2).map(renderTab)}
        </View>

        <TouchableOpacity
          style={{
            position: "absolute",
            width: FAB_SIZE,
            height: FAB_SIZE,
            borderRadius: FAB_SIZE / 2,
            backgroundColor: "#CD6C37",
            left: width / 2 - FAB_SIZE / 2,
            top: -FAB_SIZE / 2 + 6,
            justifyContent: "center",
            alignItems: "center",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 6,
            elevation: 8,
          }}
          activeOpacity={0.85}
          onPress={() => {
            if (activeTabName === "FeedTab") {
              setIsFabMenuOpen((open) => !open);
            } else if (activeTabName === "RecipesTab") {
              useFabStore.getState().fire("RecipesTab");
            } else if (activeTabName === "MealPlanTab") {
              useFabStore.getState().fire("MealPlanTab");
            } else if (activeTabName === "ProfileTab") {
              rootNavigationRef.current?.navigate("Add");
            }
          }}
        >
          <MaterialIcons name={isFabMenuOpen && activeTabName === "FeedTab" ? "close" : "add"} size={32} color="#fff" />
        </TouchableOpacity>
      </View>
    </>
  );
};

const ActionButton = ({
  icon,
  label,
  backgroundColor,
  iconColor,
  labelColor,
  onPress,
  disabled = false,
}: {
  icon: MaterialIconName;
  label: string;
  backgroundColor: string;
  iconColor: string;
  labelColor: string;
  onPress: () => void;
  disabled?: boolean;
}) => {
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 18,
        paddingVertical: 13,
        borderRadius: 16,
        backgroundColor,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.18,
        shadowRadius: 8,
        elevation: 6,
        opacity: disabled ? 0.72 : 1,
        gap: 10,
      }}
    >
      <MaterialIcons name={icon} size={20} color={iconColor} />
      <Text style={{ fontSize: 13, fontWeight: "700", color: labelColor, letterSpacing: 0.2 }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
};

export default CustomTabBar;
