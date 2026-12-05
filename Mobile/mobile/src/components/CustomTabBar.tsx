import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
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
      activeNestedRouteName === "MealPlanCalendar" ||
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

  // ── Center button: its icon follows the screen, and it hides where it has
  // nothing to do (Pantry → Meals, Profile). Changes animate smoothly.
  const pantrySection = useFabStore((s) => s.pantrySection);
  const mealPlanSection = useFabStore((s) => s.mealPlanSection);
  const fabIcon: MaterialIconName | null = (() => {
    switch (activeTabName) {
      case "FeedTab":
        return isFabMenuOpen ? "close" : "add";
      case "RecipesTab":
        if (pantrySection === "meals") return null;
        return pantrySection === "shoplist" ? "shopping-cart" : "kitchen";
      case "MealPlanTab":
        return mealPlanSection === "foodlog" ? "post-add" : "edit-calendar";
      case "ProfileTab":
        return null;
      default:
        return "add";
    }
  })();
  const fabVisible = fabIcon !== null;
  const [shownIcon, setShownIcon] = useState<MaterialIconName>(fabIcon ?? "add");
  const iconAnim = useRef(new Animated.Value(1)).current;
  const fabAnim = useRef(new Animated.Value(fabVisible ? 1 : 0)).current;
  const fabWasVisibleRef = useRef(fabVisible);
  // Width of the gap between the tabs that the button sits in — closes when
  // the button hides so the 4 tabs spread out evenly (layout, so JS driver).
  const gapAnim = useRef(new Animated.Value(fabVisible ? 1 : 0)).current;

  useEffect(() => {
    const config = {
      toValue: fabVisible ? 1 : 0,
      duration: 320,
      easing: Easing.inOut(Easing.cubic),
    };
    Animated.parallel([
      Animated.timing(fabAnim, { ...config, useNativeDriver: true }),
      Animated.timing(gapAnim, { ...config, useNativeDriver: false }),
    ]).start();
  }, [fabVisible, fabAnim, gapAnim]);

  useEffect(() => {
    const wasVisible = fabWasVisibleRef.current;
    fabWasVisibleRef.current = fabVisible;
    if (!fabIcon || fabIcon === shownIcon) return;
    // Coming back from hidden: it grows in already showing the new icon.
    if (!wasVisible) {
      setShownIcon(fabIcon);
      iconAnim.setValue(1);
      return;
    }
    // Swap: old icon shrinks/turns away, new one eases in.
    Animated.timing(iconAnim, {
      toValue: 0,
      duration: 130,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) return;
      setShownIcon(fabIcon);
      Animated.timing(iconAnim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fabIcon]);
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
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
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
                icon="smart-toy"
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
        {/* Fills the notch in while the center button is hidden */}
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            left: startX - 1,
            width: curveWidth + 2,
            height: CURVE_DEPTH + 48,
            backgroundColor: "#194132",
            opacity: fabAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          }}
        />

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
          <Animated.View
            style={{ width: gapAnim.interpolate({ inputRange: [0, 1], outputRange: [0, FAB_SIZE + 16] }) }}
          />
          {tabRoutes.slice(2).map(renderTab)}
        </View>

        <Animated.View
          pointerEvents={fabVisible ? "auto" : "none"}
          style={{
            position: "absolute",
            width: FAB_SIZE,
            height: FAB_SIZE,
            left: width / 2 - FAB_SIZE / 2,
            top: -FAB_SIZE / 2 + 6,
            opacity: fabAnim,
            transform: [
              { scale: fabAnim.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
              { translateY: fabAnim.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) },
            ],
          }}
        >
        <TouchableOpacity
          style={{
            width: FAB_SIZE,
            height: FAB_SIZE,
            borderRadius: FAB_SIZE / 2,
            backgroundColor: "#CD6C37",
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
          <Animated.View
            style={{
              opacity: iconAnim,
              transform: [
                { scale: iconAnim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                { rotate: iconAnim.interpolate({ inputRange: [0, 1], outputRange: ["-90deg", "0deg"] }) },
              ],
            }}
          >
            <MaterialIcons name={shownIcon} size={shownIcon === "add" || shownIcon === "close" ? 32 : 27} color="#fff" />
          </Animated.View>
        </TouchableOpacity>
        </Animated.View>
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
