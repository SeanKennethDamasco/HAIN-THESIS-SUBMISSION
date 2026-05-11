import React from "react";
import { View, Text, ScrollView, TouchableOpacity } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, NavigationProp, ParamListBase } from "@react-navigation/native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";

type AppNavigation = NavigationProp<ParamListBase>;

type MenuItem = {
  title: string;
  onPress: (navigation: AppNavigation) => void;
  icon?: keyof typeof Ionicons.glyphMap;
  renderIcon?: () => React.ReactNode;
};

const menuItems: MenuItem[] = [
  {
    title: "Allergens",
    renderIcon: () => (
      <View className="w-10 h-10 rounded-full bg-gray-100 justify-center items-center mr-3">
        <MaterialCommunityIcons name="peanut-outline" size={22} color="#6b7280" />
      </View>
    ),
    onPress: (navigation) => navigation.navigate("AllergensScreen" as never),
  },
  {
    icon: "thumbs-down-outline",
    title: "Disliked Foods",
    onPress: (navigation) => navigation.navigate("DislikedFoodsScreen" as never),
  },
];

export default function FoodRestrictions() {
  const navigation = useNavigation<AppNavigation>();

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{
          paddingVertical: 14,
          borderBottomWidth: 1,
          borderBottomColor: "#e5e7eb",
        }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Food Restrictions
        </Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        <View className="mx-4 mt-6">
          <View className="bg-white rounded-2xl px-4">
            {menuItems.map((item, index) => {
              const isLast = index === menuItems.length - 1;
              return (
                <TouchableOpacity
                  key={item.title}
                  className={`flex-row items-center justify-between py-4 ${
                    !isLast ? "border-b border-gray-100" : ""
                  }`}
                  onPress={() => item.onPress(navigation)}
                >
                  <View className="flex-row items-center">
                    {item.renderIcon ? (
                      item.renderIcon()
                    ) : (
                      <View className="w-10 h-10 rounded-full bg-gray-100 justify-center items-center mr-3">
                        <Ionicons name={item.icon!} size={20} color="#6b7280" />
                      </View>
                    )}
                    <Text className="text-base text-gray-800">{item.title}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#d1d5db" />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}