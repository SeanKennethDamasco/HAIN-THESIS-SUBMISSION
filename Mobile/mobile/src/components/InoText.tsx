import React from "react";
import { StyleProp, TextStyle } from "react-native";
import Text from "./Text";
import { inoSegments } from "../utils/inoText";

/**
 * Renders an Ino reply with real bold/italic instead of "**" markers.
 * Bold uses Montserrat Bold by name (fontWeight alone doesn't switch a custom
 * font on iOS).
 */
export default function InoText({
  text,
  style,
  boldStyle,
  numberOfLines,
}: {
  text: string;
  style?: StyleProp<TextStyle>;
  boldStyle?: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {inoSegments(text).map((seg, i) =>
        seg.bold ? (
          <Text key={i} className="font-bold" style={[{ fontWeight: "700" }, boldStyle]}>
            {seg.text}
          </Text>
        ) : seg.italic ? (
          <Text key={i} style={{ fontStyle: "italic" }}>
            {seg.text}
          </Text>
        ) : (
          seg.text
        ),
      )}
    </Text>
  );
}
