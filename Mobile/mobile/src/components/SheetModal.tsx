import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Dimensions, Easing, LayoutChangeEvent, Modal, ModalProps, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { cssInterop } from "nativewind";

/**
 * Drop-in replacement for a transparent bottom-sheet `<Modal animationType="slide">`.
 *
 * The native "slide" animation moves the whole window — dark backdrop
 * included — up like a slideshow. Here the backdrop fades in instead, and
 * the part wrapped in <SheetSlide> glides up from the bottom with an
 * ease-out curve (and back down, eased, when closing).
 *
 *   <SheetModal visible={open} onRequestClose={close}>
 *     <Pressable style={backdrop} onPress={close}>
 *       <SheetSlide style={sheetStyle}>…</SheetSlide>
 *     </Pressable>
 *   </SheetModal>
 */

const OPEN_MS = 340;
const CLOSE_MS = 230;

const SheetProgressContext = createContext<Animated.Value | null>(null);

export default function SheetModal({
  visible = true, // same default as RN Modal (some pickers mount it without `visible`)
  children,
  animationType: _ignored,
  transparent: _transparent,
  ...rest
}: ModalProps) {
  // Stay mounted while the close animation runs, then hide the native modal.
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: OPEN_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(progress, {
        toValue: 0,
        duration: CLOSE_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, progress]);

  // The backdrop finishes fading a little before the sheet lands.
  const opacity = useMemo(
    () => progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
    [progress],
  );

  return (
    <Modal {...rest} transparent visible={mounted} animationType="none">
      <SheetProgressContext.Provider value={progress}>
        <Animated.View style={{ flex: 1, opacity }}>{children}</Animated.View>
      </SheetProgressContext.Provider>
    </Modal>
  );
}

const animatedCache = new Map<any, any>();
function animated(component: any) {
  if (component === View || component === Animated.View) return Animated.View;
  if (!animatedCache.has(component)) {
    animatedCache.set(component, Animated.createAnimatedComponent(component));
  }
  return animatedCache.get(component);
}

/**
 * The sheet itself — slides up from the bottom inside a <SheetModal>.
 * Renders a View by default; pass `as` to keep the original element
 * (e.g. as={Pressable}). Outside a SheetModal it renders normally.
 */
export function SheetSlide({
  as = View,
  style,
  onLayout,
  children,
  ...rest
}: { as?: any; style?: any; onLayout?: (e: LayoutChangeEvent) => void; children?: React.ReactNode; [key: string]: any }) {
  const progress = useContext(SheetProgressContext);
  const [height, setHeight] = useState(() => Dimensions.get("window").height * 0.6);
  const translateY = useMemo(
    () => progress?.interpolate({ inputRange: [0, 1], outputRange: [height + 24, 0] }),
    [progress, height],
  );
  const Component = progress ? animated(as) : as;

  if (!progress || !translateY) {
    return (
      <Component style={style} onLayout={onLayout} {...rest}>
        {children}
      </Component>
    );
  }

  return (
    <Component
      {...rest}
      style={[style, { transform: [{ translateY }] }]}
      onLayout={(e: LayoutChangeEvent) => {
        const h = e.nativeEvent.layout.height;
        if (h > 0 && Math.abs(h - height) > 1) setHeight(h);
        onLayout?.(e);
      }}
    >
      {children}
    </Component>
  );
}

/** Rounded top corners for full-height sheets (forms, planners…). */
export const SHEET_PAGE_RADIUS = 28;

/**
 * A full-height page shown as a sheet inside <SheetModal>: dimmed strip
 * under the status bar, then the page with rounded top corners that glides
 * up. Tapping the strip runs `onBackdropPress` (usually the close action).
 */
export function SheetPage({
  children,
  onBackdropPress,
  backgroundColor = "#fff",
}: {
  children: React.ReactNode;
  onBackdropPress?: () => void;
  backgroundColor?: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}>
      <Pressable
        style={{ height: insets.top + 10 }}
        onPress={onBackdropPress}
        disabled={!onBackdropPress}
        accessibilityLabel="Close"
      />
      <SheetSlide
        style={{
          flex: 1,
          backgroundColor,
          borderTopLeftRadius: SHEET_PAGE_RADIUS,
          borderTopRightRadius: SHEET_PAGE_RADIUS,
          overflow: "hidden",
        }}
      >
        {children}
      </SheetSlide>
    </View>
  );
}

// Sheets styled with Tailwind classes (className="… rounded-t-3xl") keep
// their look: NativeWind turns className into style before SheetSlide.
cssInterop(SheetSlide, { className: "style" });
