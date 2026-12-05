import React from "react";
import { View } from "react-native";
import Text from "../Text";
import { Ionicons } from "@expo/vector-icons";

type Props = {
  cookingTime?: string | number | null;
  servings?: string | number | null;
  paddingHorizontal?: number;
  marginBottom?: number;
};

const RecipeMetaRow = ({ cookingTime, servings, paddingHorizontal = 0, marginBottom = 0 }: Props) => {
  if (!cookingTime && !servings) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal, marginBottom }}>
      {cookingTime ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Ionicons name="time-outline" size={15} color="#6b7280" />
          <Text style={{ fontSize: 14, color: "#6b7280", fontWeight: "500" }}>{cookingTime} min</Text>
        </View>
      ) : null}
      {servings ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Ionicons name="people-outline" size={15} color="#6b7280" />
          <Text style={{ fontSize: 14, color: "#6b7280", fontWeight: "500" }}>{servings} pax</Text>
        </View>
      ) : null}
    </View>
  );
};

export default RecipeMetaRow;
