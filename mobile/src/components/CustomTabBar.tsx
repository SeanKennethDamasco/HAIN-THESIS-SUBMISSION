import React from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Dimensions,
  Platform,
  Image,
} from "react-native";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { MaterialIcons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import { useFabStore } from "../store/fabStore";
import { useAuthStore } from "../store/authStore";

const { width } = Dimensions.get("window");

const TAB_BAR_HEIGHT = 40;
const CURVE_DEPTH = 24;
const FAB_SIZE = 54;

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

const CustomTabBar = ({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps) => {
  const profileImageUrl = useAuthStore((store) => store.user?.profile_image_url);
  const activeRoute = state.routes[state.index];
  const isProfileSubScreen =
    activeRoute?.name === "ProfileTab" &&
    activeRoute?.state?.index !== undefined &&
    (activeRoute.state.index as number) > 0;
  const isMealPlanSubScreen =
    activeRoute?.name === "MealPlanTab" &&
    activeRoute?.state?.index !== undefined &&
    (activeRoute.state.index as number) > 0;
  const activeNestedRouteName =
    activeRoute?.state?.routes?.[(activeRoute.state.index as number) || 0]
      ?.name;
  const activeNestedRoute =
    activeRoute?.state?.routes?.[(activeRoute.state.index as number) || 0];
  const isNotificationsScreen =
    activeRoute?.name === "FeedTab" &&
    activeNestedRouteName === "Notifications";
  const hideForRecipeDetail = activeNestedRouteName === "RecipeDetail";
  const hideForNotificationDetail =
    activeRoute?.name === "FeedTab" &&
    activeNestedRouteName === "PostFeed" &&
    Boolean((activeNestedRoute?.params as any)?.hideTabBar || (activeNestedRoute?.params as any)?.fromNotification);

  if (isProfileSubScreen || isMealPlanSubScreen || isNotificationsScreen || hideForRecipeDetail || hideForNotificationDetail) return null;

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

  const bottomPadding = Platform.OS === "ios" ? 24 : 12;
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
    <View
      style={{
        position: "absolute",
        bottom: 0,
        left: 0,
        right: 0,
        height: totalHeight,
      }}
    >
      {/* Background with FAB notch curve */}
      <Svg
        width={width}
        height={totalHeight}
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        <Path d={path} fill="#194132" />
      </Svg>

      {/* Tab icons row */}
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
        {/* Left two tabs */}
        {tabRoutes.slice(0, 2).map(renderTab)}

        {/* Spacer for FAB */}
        <View style={{ width: FAB_SIZE + 16 }} />

        {/* Right two tabs */}
        {tabRoutes.slice(2).map(renderTab)}
      </View>

      {/* Center FAB */}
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
          const activeRouteName = state.routes[state.index]?.name;
          if (
            activeRouteName === "RecipesTab" ||
            activeRouteName === "FeedTab" ||
            activeRouteName === "MealPlanTab"
          ) {
            useFabStore.getState().fire(activeRouteName);
          } else {
            navigation.navigate("AddTab");
          }
        }}
      >
        <MaterialIcons name="add" size={32} color="#fff" />
      </TouchableOpacity>
    </View>
  );
};

export default CustomTabBar;
