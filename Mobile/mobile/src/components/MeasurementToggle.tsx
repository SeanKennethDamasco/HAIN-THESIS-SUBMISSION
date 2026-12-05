import React from "react";
import { TouchableOpacity, View } from "react-native";
import Text from "./Text";
import { useMeasurementStore } from "../store/measurementStore";

/**
 * Small "Dec | Frac" switch shown next to ingredient lists. The choice applies
 * across the whole app (and is remembered).
 */
export default function MeasurementToggle({ accent = "#194132" }: { accent?: string }) {
  const format = useMeasurementStore((s) => s.format);
  const setFormat = useMeasurementStore((s) => s.setFormat);
  const options = [
    { key: "decimal" as const, label: "Dec", a11y: "Show decimals" },
    { key: "fraction" as const, label: "Frac", a11y: "Show fractions" },
  ];
  return (
    <View style={{ flexDirection: "row", backgroundColor: "#f3f4f6", borderRadius: 999, padding: 2 }}>
      {options.map((o) => {
        const active = format === o.key;
        return (
          <TouchableOpacity
            key={o.key}
            onPress={() => setFormat(o.key)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.a11y}
            style={{
              minWidth: 38,
              alignItems: "center",
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 999,
              backgroundColor: active ? accent : "transparent",
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#fff" : "#6b7280" }}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
