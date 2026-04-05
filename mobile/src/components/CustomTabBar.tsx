import React from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Dimensions,
  Platform,
} from "react-native";
import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import { useFabStore } from "../store/fabStore";

const { width } = Dimensions.get("window");
const TAB_BAR_HEIGHT = 60;
const CURVE_DEPTH = 15;
const FAB_SIZE = 55;
const CORNER_RADIUS = 30;

const CustomTabBar = ({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps) => {
  const getIcon = (routeName: string, focused: boolean) => {
    const iconColor = focused ? "#CD6C37" : "#fff";
    const size = 26;

    switch (routeName) {
      case "FeedTab":
        return (
          <View className=" items-center">
            <Ionicons name="newspaper-outline" size={size} color={iconColor} />
            <Text className={`text-[${iconColor}] text-white`}>Feed</Text>
          </View>
        );
      case "RecipesTab":
        return (
          <View className=" items-center">
            <Ionicons name="restaurant-outline" size={size} color={iconColor} />
            <Text className={`text-[${iconColor}] text-white`}>Pantry</Text>
          </View>
        );
      case "MealPlanTab":
        return (
          <View className=" items-center">
            <Ionicons name="clipboard-outline" size={size} color={iconColor} />
            <Text className={`text-[${iconColor}] text-white`}>Plan</Text>
          </View>
        );
      case "ProfileTab":
        return (
          <View className=" items-center">
            <Ionicons name="person-outline" size={size} color={iconColor} />
            <Text className={`text-[${iconColor}] text-white`}>Profile</Text>
          </View>
        );
      default:
        return <Ionicons name="home-outline" size={size} color={iconColor} />;
    }
  };

  // Filter out the center "Add" tab from rendering in the tab bar
  const activeRoute = state.routes[state.index];
  const isProfileSubScreen =
    activeRoute?.name === "ProfileTab" &&
    activeRoute?.state?.index !== undefined &&
    (activeRoute.state.index as number) > 0;

  if (isProfileSubScreen) return null;

  const tabRoutes = state.routes.filter((route) => route.name !== "AddTab");

  // Shallow, wide curve path with rounded corners
  const curveWidth = 100;
  const startX = (width - curveWidth) / 2;
  const endX = (width + curveWidth) / 2;

  const path = `
    M0,${CORNER_RADIUS}
    Q0,0 ${CORNER_RADIUS},0
    L${startX},0
    Q${startX + 10},0 ${startX + 20},${CURVE_DEPTH}
    Q${width / 2},${CURVE_DEPTH + 50} ${endX - 20},${CURVE_DEPTH}
    Q${endX - 10},0 ${endX},0
    L${width - CORNER_RADIUS},0
    Q${width},0 ${width},${CORNER_RADIUS}
    L${width},${TAB_BAR_HEIGHT + CURVE_DEPTH + 40}
    L0,${TAB_BAR_HEIGHT + CURVE_DEPTH + 40}
    Z
  `;

  const bottomPadding = Platform.OS === "ios" ? 25 : 15;
  const totalHeight = TAB_BAR_HEIGHT + CURVE_DEPTH + bottomPadding;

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
      {/* Curved Background */}
      <Svg
        width={width}
        height={totalHeight}
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        <Path d={path} fill="#194132" />
      </Svg>

      {/* Tab Icons */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: CURVE_DEPTH + 8,
          height: TAB_BAR_HEIGHT - 10,
          flexDirection: "row",
          justifyContent: "space-evenly",
          alignItems: "center",
          paddingHorizontal: 10,
        }}
      >
        {tabRoutes.slice(0, 2).map((route) => {
          const focused =
            state.index ===
            state.routes.findIndex((r) => r.name === route.name);

          return (
            <TouchableOpacity
              key={route.key}
              onPress={() => navigation.navigate(route.name)}
              style={{
                alignItems: "center",
                justifyContent: "center",
                padding: 12,
              }}
            >
              {getIcon(route.name, focused)}
            </TouchableOpacity>
          );
        })}

        {/* Spacer for FAB */}
        <View style={{ width: FAB_SIZE }} />

        {tabRoutes.slice(2).map((route) => {
          const focused =
            state.index ===
            state.routes.findIndex((r) => r.name === route.name);

          return (
            <TouchableOpacity
              key={route.key}
              onPress={() => navigation.navigate(route.name)}
              style={{
                alignItems: "center",
                justifyContent: "center",
                padding: 12,
              }}
            >
              {getIcon(route.name, focused)}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Center FAB - positioned above the curve */}
      <TouchableOpacity
        style={{
          position: "absolute",
          width: FAB_SIZE,
          height: FAB_SIZE,
          borderRadius: FAB_SIZE / 2,
          backgroundColor: "#CD6C37",
          left: width / 2 - FAB_SIZE / 2,
          top: -30,
          justifyContent: "center",
          alignItems: "center",
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.3,
          shadowRadius: 6,
          elevation: 8,
        }}
        onPress={() => {
          const activeRouteName = state.routes[state.index]?.name;
          if (activeRouteName === "RecipesTab" || activeRouteName === "FeedTab" || activeRouteName === "MealPlanTab") {
            useFabStore.getState().fire(activeRouteName);
          } else {
            navigation.navigate("AddTab");
          }
        }}
      >
        <Ionicons name="add" size={32} color="#fff" />
      </TouchableOpacity>
    </View>
  );
};

export default CustomTabBar;