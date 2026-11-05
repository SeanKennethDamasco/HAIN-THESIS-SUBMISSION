import React from "react";
import { View, ScrollView, TouchableOpacity } from "react-native";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, NavigationProp, ParamListBase } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";

type AppNavigation = NavigationProp<ParamListBase>;

type MenuItem = {
  title: string;
  onPress: (navigation: AppNavigation) => void;
  icon: keyof typeof Ionicons.glyphMap;
  /** What's saved now, shown under the title. */
  values: (user: ReturnType<typeof useAuthStore.getState>["user"]) => string[] | undefined;
};

// "Milk, Egg, Fish +2" — or "None".
const summary = (values?: string[]) => {
  const list = (values ?? []).filter(Boolean);
  if (list.length === 0) return "None";
  const shown = list.slice(0, 3).join(", ");
  return list.length > 3 ? `${shown} +${list.length - 3}` : shown;
};

const menuItems: MenuItem[] = [
  {
    icon: "warning-outline",
    title: "Allergens",
    onPress: (navigation) => navigation.navigate("AllergensScreen" as never),
    values: (user) => user?.allergens,
  },
  {
    icon: "heart-dislike-outline",
    title: "Disliked Foods",
    onPress: (navigation) => navigation.navigate("DislikedFoodsScreen" as never),
    values: (user) => user?.disliked_foods,
  },
];

export default function FoodRestrictions() {
  const navigation = useNavigation<AppNavigation>();
  const user = useAuthStore((s) => s.user);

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
                  <View className="flex-row items-center flex-1 mr-3">
                    <Ionicons name={item.icon} size={22} color="#6b7280" style={{ marginRight: 14 }} />
                    <View className="flex-1">
                      <Text className="text-base text-gray-800">{item.title}</Text>
                      <Text className="text-sm text-gray-400 mt-0.5" numberOfLines={1}>
                        {summary(item.values(user))}
                      </Text>
                    </View>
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