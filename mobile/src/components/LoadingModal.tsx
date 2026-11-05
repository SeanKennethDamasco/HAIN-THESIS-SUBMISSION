import React, { useEffect, useState } from "react";
import { Animated, Easing, Keyboard, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { LoaderToneContext } from "./HainLoaders";
import SafeBoundary from "./SafeBoundary";

/**
 * Modal-style "busy" overlay: the screen behind is dimmed and softly
 * blurred, and the loader sits dead-centre on it with no card around it
 * (loaders inside switch to their "onDark" look). It scales in, and closes
 * the keyboard when it appears. Taps on the screen behind are
 * blocked while it's up.
 *
 *   <LoadingModal visible={isLoading} label="Signing you in">
 *     <CookingPotLoader />
 *     <Text>Signing you in…</Text>
 *   </LoadingModal>
 *
 * Deliberately NOT a react-native <Modal>: on iOS a Modal closing while
 * another one opens (hainAlert is a Modal) can stop the second one from
 * showing — e.g. a "Couldn't get suggestions" alert right as loading ends.
 * Render it as the LAST child of whatever it should cover (a screen root,
 * or the app root to also cover the tab bar).
 *
 * The blur is real on iOS; on Android expo-blur falls back to a translucent
 * tint, which the dim layer already covers.
 */
export default function LoadingModal({
  visible,
  label,
  children,
}: {
  visible: boolean;
  label: string;
  children: React.ReactNode;
}) {
  const progress = useState(() => new Animated.Value(0))[0];
  // Stay mounted through the fade-out, then unmount.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    // Put the keyboard away so it doesn't cover the loader (e.g. tapping
    // "Add Item" or "Sign in" straight from a text field).
    if (visible) Keyboard.dismiss();
    const anim = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 220 : 160,
      easing: visible ? Easing.out(Easing.back(1.4)) : Easing.in(Easing.quad),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => anim.stop();
  }, [visible, progress]);

  if (!mounted) return null;

  const backdrop = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" });

  return (
    <View
      // Blocks taps on whatever is underneath.
      onStartShouldSetResponder={() => true}
      style={[StyleSheet.absoluteFill, styles.root]}
      pointerEvents={visible ? "auto" : "none"}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdrop }]}>
        <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(6, 22, 16, 0.55)" }]} />
      </Animated.View>

      <Animated.View
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityViewIsModal
        style={[
          styles.content,
          {
            opacity: backdrop,
            transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
          },
        ]}
      >
        {/* If a loader's art ever fails, the dim + blur stays and the art is just skipped */}
        <SafeBoundary name="loader">
          <LoaderToneContext.Provider value="onDark">{children}</LoaderToneContext.Provider>
        </SafeBoundary>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    zIndex: 1000,
    elevation: 1000,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  content: {
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
  },
});
