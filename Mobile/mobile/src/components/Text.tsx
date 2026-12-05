import React from "react";
import { Text as RNText, TextProps } from "react-native";

/**
 * Auto-applies the correct Montserrat font variant based on the className
 * weight utility (font-bold → Montserrat_700Bold, etc.).
 * Explicit `font-montserrat-*` classes are respected as-is.
 */
function getMontserratFamily(className?: string): string {
  const c = className ?? "";
  // Already using an explicit montserrat variant — don't override
  if (/\bfont-montserrat(?:-\w+)?\b/.test(c)) return "";
  // Map Tailwind weight utilities to loaded Montserrat font names
  if (/\b(?:font-bold|font-extrabold|font-black)\b/.test(c))
    return "Montserrat_700Bold";
  if (/\bfont-semibold\b/.test(c)) return "Montserrat_600SemiBold";
  if (/\bfont-medium\b/.test(c)) return "Montserrat_500Medium";
  return "Montserrat_400Regular";
}

const Text = React.forwardRef<RNText, TextProps>(
  ({ className, style, ...props }, ref) => {
    const fontFamily = getMontserratFamily(className);
    const baseStyle = fontFamily ? { fontFamily } : undefined;
    const mergedStyle = baseStyle
      ? [baseStyle, ...(Array.isArray(style) ? style : style ? [style] : [])]
      : style;

    return (
      <RNText
        ref={ref}
        className={className}
        style={mergedStyle}
        {...props}
      />
    );
  },
);

Text.displayName = "Text";
export default Text;
