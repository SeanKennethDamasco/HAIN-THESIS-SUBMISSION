import React from "react";
import { StyleProp, TextStyle } from "react-native";
import Text from "./Text";

/**
 * The quiet line under every AI feature (Ino chat, voice, meal suggestions,
 * AI meal plans, AI recipe drafts): "Ino can make mistakes. Check important
 * info." Plain small gray text, centered — no icon, no box, no color.
 *
 *   <AiDisclaimer />                       // light backgrounds
 *   <AiDisclaimer color="rgba(255,255,255,0.6)" />  // dark backgrounds
 */
export const AI_DISCLAIMER = "Ino can make mistakes. Check important info.";

export default function AiDisclaimer({
  color = "#9ca3af",
  style,
}: {
  color?: string;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      accessibilityRole="text"
      style={[{ fontSize: 12, lineHeight: 16, color, textAlign: "center", paddingHorizontal: 24 }, style]}
    >
      {AI_DISCLAIMER}
    </Text>
  );
}
