import React from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";
import { useOfflineStore } from "../utils/offlineSync";

/**
 * Small "Waiting to sync" marker for a pantry/grocery item changed while
 * offline. Renders nothing once the change has reached the server.
 */
export default function PendingSyncBadge({ id, compact = false }: { id: string; compact?: boolean }) {
  const pending = useOfflineStore((s) => s.pendingIds.includes(id));
  if (!pending) return null;

  return (
    <View
      accessibilityLabel="Waiting to sync"
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        // The full label (pantry cards) is plain text; the compact icon keeps a soft chip.
        backgroundColor: compact ? "#FDF3E4" : "transparent",
        borderRadius: 999,
        paddingHorizontal: compact ? 5 : 0,
        paddingVertical: compact ? 2 : 0,
        marginTop: compact ? 0 : 4,
        marginLeft: compact ? 6 : 0,
      }}
    >
      <Ionicons name="time-outline" size={11} color="#C77712" />
      {!compact && (
        <Text style={{ fontSize: 10, fontFamily: "Montserrat_600SemiBold", color: "#C77712", marginLeft: 3 }}>
          Waiting to sync
        </Text>
      )}
    </View>
  );
}
