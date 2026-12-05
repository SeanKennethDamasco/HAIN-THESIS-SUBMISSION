import React, { forwardRef, useState } from "react";
import { TextInput, TextInputProps } from "react-native";
import { formatAmount, useFormatAmount } from "../utils/formatAmount";

/**
 * TextInput for amounts/quantities (same props as TextInput).
 * - Not focused: shows the value in the app-wide style (½ or 0.5).
 * - Focused: shows the plain value to edit; "1/2", "1 1/2" and "½" work.
 * - On blur: saves it as a plain decimal ("0.5"), which grocery lists,
 *   pantry matching and scaling rely on.
 */
const AmountInput = forwardRef<TextInput, TextInputProps>(
  ({ value, onChangeText, onFocus, onBlur, ...rest }, ref) => {
    const fmtAmount = useFormatAmount();
    const [focused, setFocused] = useState(false);
    const shown = focused ? value ?? "" : fmtAmount(value ?? "");
    return (
      <TextInput
        ref={ref}
        {...rest}
        value={shown}
        onChangeText={onChangeText}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          const normalized = formatAmount(value ?? "", "decimal");
          if (normalized !== (value ?? "")) onChangeText?.(normalized);
          onBlur?.(e);
        }}
      />
    );
  },
);
AmountInput.displayName = "AmountInput";

export default AmountInput;
