import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Dimensions,
  Platform,
  Image,
  Modal,
  Pressable,
} from "react-native";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { MaterialIcons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthStore } from "../store/authStore";
import { useFabStore } from "../store/fabStore";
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

const HIDE_NESTED_ROUTES = new Set(["RecipeDetail", "CookingAssistant", "OfficialRecipeDetail", "Search", "SearchAllPosts", "SearchAllHain"]);

const CustomTabBar = ({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps) => {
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
  const hideForNotificationDetail =
    activeRoute?.name === "FeedTab" &&
    activeNestedRouteName === "PostFeed" &&
    Boolean((activeNestedRoute?.params as any)?.hideTabBar || (activeNestedRoute?.params as any)?.fromNotification);

  if (isProfileSubScreen || isMealPlanSubScreen || isNotificationsScreen || HIDE_NESTED_ROUTES.has(activeNestedRouteName ?? "") || hideForNotificationDetail) return null;

  const tabRoutes = state.routes.filter((r) => r.name !== "AddTab");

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
        onPress={() => navigation.navigate(route.name)}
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
            <View style={{ flexDirection: "row", alignItems: "flex-end", marginLeft: -12 }}>
              <ActionButton
                icon="edit"
                label="CREATE POST"
                backgroundColor="#fff"
                iconColor="#194132"
                labelColor="#111827"
                onPress={() => {
                  setIsFabMenuOpen(false);
                  (navigation as any).navigate("FeedTab", { screen: "CreatePost" });
                }}
              />
              <View style={{ width: 44 }} />
              <ActionButton
                icon="auto-awesome"
                label="AI CHEF"
                backgroundColor="#fff"
                iconColor="#194132"
                labelColor="#111827"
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
              navigation.navigate("AddTab" as never);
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
    <View style={{ alignItems: "center" }}>
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={disabled}
        onPress={onPress}
        style={{
          width: ACTION_SIZE,
          height: ACTION_SIZE,
          borderRadius: ACTION_SIZE / 2,
          backgroundColor,
          justifyContent: "center",
          alignItems: "center",
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 3 },
          shadowOpacity: 0.22,
          shadowRadius: 5,
          elevation: 6,
          opacity: disabled ? 0.72 : 1,
        }}
      >
        <MaterialIcons name={icon} size={28} color={iconColor} />
      </TouchableOpacity>
      <View
        style={{
          marginTop: 8,
          paddingHorizontal: 12,
          paddingVertical: 5,
          borderRadius: 999,
          backgroundColor: "rgba(255,255,255,0.9)",
        }}
      >
        <Text style={{ fontSize: 10, fontWeight: "700", color: labelColor, letterSpacing: 0 }}>
          {label}
        </Text>
      </View>
    </View>
  );
};

export default CustomTabBar;
