import React, { useCallback, useEffect, useRef } from "react";
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  KeyboardAvoidingView as RNKeyboardAvoidingView,
  KeyboardAvoidingViewProps,
  KeyboardEvent,
  LayoutChangeEvent,
  Platform,
  View,
} from "react-native";

/**
 * App-wide KeyboardAvoidingView (same props as React Native's).
 *
 * iOS: lifts the content by exactly how much the keyboard overlaps this view.
 * React Native's own version measures the view relative to its parent and
 * reads the keyboard size before the suggestion bar appears, so on newer
 * iPhones inputs ended up half under the keyboard. Here the view is measured
 * in window coordinates against the keyboard's real top edge, and corrected
 * again once the keyboard has settled. Pure JS — works in Expo Go and builds.
 *
 * Android: React Native's version, unchanged.
 */
export default function KeyboardAvoidingView(props: KeyboardAvoidingViewProps) {
  if (Platform.OS !== "ios") return <RNKeyboardAvoidingView {...props} />;
  return <IOSKeyboardAvoidingView {...props} />;
}

const KEYBOARD_EASING = Easing.bezier(0.17, 0.59, 0.4, 0.77);

function IOSKeyboardAvoidingView({
  enabled = true,
  style,
  children,
  onLayout,
  // Not needed: the view is measured in window coordinates.
  keyboardVerticalOffset: _offset,
  behavior: _behavior,
  contentContainerStyle: _contentContainerStyle,
  ...rest
}: KeyboardAvoidingViewProps) {
  const viewRef = useRef<View>(null);
  const padding = useRef(new Animated.Value(0)).current;
  const keyboardTopRef = useRef<number | null>(null);

  const apply = useCallback(
    (duration: number) => {
      const keyboardTop = keyboardTopRef.current;
      if (!enabled || keyboardTop == null) {
        Animated.timing(padding, {
          toValue: 0,
          duration,
          easing: KEYBOARD_EASING,
          useNativeDriver: false,
        }).start();
        return;
      }
      viewRef.current?.measureInWindow((_x, y, _w, height) => {
        const overlap = Math.max(0, y + height - keyboardTop);
        Animated.timing(padding, {
          toValue: overlap,
          duration,
          easing: KEYBOARD_EASING,
          useNativeDriver: false,
        }).start();
      });
    },
    [enabled, padding],
  );

  useEffect(() => {
    const onFrame = (e: KeyboardEvent, settle: boolean) => {
      const top = e.endCoordinates.screenY;
      // Off-screen frame = keyboard hidden.
      keyboardTopRef.current = top >= Dimensions.get("window").height ? null : top;
      apply(settle ? 120 : e.duration || 250);
    };
    const subs = [
      Keyboard.addListener("keyboardWillChangeFrame", (e) => onFrame(e, false)),
      // Final frame (includes the suggestion bar that can appear late).
      Keyboard.addListener("keyboardDidChangeFrame", (e) => onFrame(e, true)),
      Keyboard.addListener("keyboardDidShow", (e) => onFrame(e, true)),
      Keyboard.addListener("keyboardWillHide", (e) => {
        keyboardTopRef.current = null;
        apply(e.duration || 250);
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [apply]);

  return (
    <Animated.View
      ref={viewRef as any}
      {...rest}
      style={[style, { paddingBottom: padding }]}
      onLayout={(e: LayoutChangeEvent) => {
        // The view moved/resized while the keyboard is up — re-measure.
        if (keyboardTopRef.current != null) apply(0);
        onLayout?.(e);
      }}
    >
      {children}
    </Animated.View>
  );
}
