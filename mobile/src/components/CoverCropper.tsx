import React, { useEffect, useState } from "react";
import { ActivityIndicator, Modal, StatusBar, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as ImageManipulator from "expo-image-manipulator";
import Image from "./CachedImage";
import Text from "./Text";

export type CropSource = { uri: string; width: number; height: number };

const ASPECT = 3; // cover photos are 3:1
const MAX_ZOOM = 5;
const OUTPUT_WIDTH = 1500;

/**
 * Crop a cover photo to 3:1 — drag to position, pinch to zoom. The system
 * picker's crop tool can't do this on iOS (it's always square), so covers
 * come here instead, on both platforms. Calls onDone with the cropped file.
 */
export default function CoverCropper({
  source,
  onCancel,
  onDone,
}: {
  source: CropSource | null;
  onCancel: () => void;
  onDone: (uri: string) => void;
}) {
  const { width: screenW, height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [isSaving, setIsSaving] = useState(false);

  const frameW = screenW;
  const frameH = screenW / ASPECT;
  const frameTop = (screenH - frameH) / 2;

  // Scale at which the image just covers the frame (zoom 1).
  const imgW = source?.width || 1;
  const imgH = source?.height || 1;
  const baseScale = Math.max(frameW / imgW, frameH / imgH);
  const baseW = imgW * baseScale;
  const baseH = imgH * baseScale;

  const zoom = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const startZoom = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  // Reset for each new photo.
  useEffect(() => {
    zoom.value = 1;
    tx.value = 0;
    ty.value = 0;
    setIsSaving(false);
  }, [source?.uri]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the frame covered: the image may never be dragged past its edges.
  const clampX = (x: number, z: number) => {
    "worklet";
    const max = (baseW * z - frameW) / 2;
    return Math.min(max, Math.max(-max, x));
  };
  const clampY = (y: number, z: number) => {
    "worklet";
    const max = (baseH * z - frameH) / 2;
    return Math.min(max, Math.max(-max, y));
  };

  const pan = Gesture.Pan()
    .onStart(() => {
      startX.value = tx.value;
      startY.value = ty.value;
    })
    .onUpdate((e) => {
      tx.value = clampX(startX.value + e.translationX, zoom.value);
      ty.value = clampY(startY.value + e.translationY, zoom.value);
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startZoom.value = zoom.value;
    })
    .onUpdate((e) => {
      const z = Math.min(MAX_ZOOM, Math.max(1, startZoom.value * e.scale));
      zoom.value = z;
      tx.value = clampX(tx.value, z);
      ty.value = clampY(ty.value, z);
    });

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: zoom.value }],
  }));

  const handleDone = async () => {
    if (!source || isSaving) return;
    setIsSaving(true);
    try {
      // The frame's area in the original image's pixels.
      const scale = baseScale * zoom.value;
      const shownW = baseW * zoom.value;
      const shownH = baseH * zoom.value;
      const left = (shownW - frameW) / 2 - tx.value;
      const top = (shownH - frameH) / 2 - ty.value;
      const width = Math.min(imgW, Math.round(frameW / scale));
      const height = Math.min(imgH, Math.round(frameH / scale));
      const originX = Math.max(0, Math.min(imgW - width, Math.round(left / scale)));
      const originY = Math.max(0, Math.min(imgH - height, Math.round(top / scale)));

      const result = await ImageManipulator.manipulateAsync(
        source.uri,
        [
          { crop: { originX, originY, width, height } },
          ...(width > OUTPUT_WIDTH ? [{ resize: { width: OUTPUT_WIDTH } }] : []),
        ],
        { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG },
      );
      onDone(result.uri);
    } catch (err) {
      console.warn("Cropping cover photo failed:", err);
      setIsSaving(false);
    }
  };

  return (
    <Modal visible={!!source} animationType="fade" statusBarTranslucent onRequestClose={onCancel}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: "#000" }}>
        <StatusBar barStyle="light-content" backgroundColor="#000" />

        <GestureDetector gesture={Gesture.Simultaneous(pan, pinch)}>
          <View style={{ flex: 1 }}>
            {source && (
              <Animated.View
                style={[
                  {
                    position: "absolute",
                    left: (frameW - baseW) / 2,
                    top: frameTop + (frameH - baseH) / 2,
                    width: baseW,
                    height: baseH,
                  },
                  imageStyle,
                ]}
              >
                <Image source={{ uri: source.uri }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              </Animated.View>
            )}

            {/* Dim everything outside the 3:1 frame */}
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, height: frameTop, backgroundColor: "rgba(0,0,0,0.62)" }} />
            <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: frameTop + frameH, bottom: 0, backgroundColor: "rgba(0,0,0,0.62)" }} />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: frameTop,
                height: frameH,
                borderTopWidth: 1,
                borderBottomWidth: 1,
                borderColor: "rgba(255,255,255,0.9)",
              }}
            />
          </View>
        </GestureDetector>

        {/* Top bar */}
        <View
          style={{
            position: "absolute",
            top: insets.top + 6,
            left: 16,
            right: 16,
            height: 44,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <TouchableOpacity onPress={onCancel} disabled={isSaving} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={{ color: "#fff", fontSize: 16 }}>Cancel</Text>
          </TouchableOpacity>
          <Text style={{ color: "#fff", fontSize: 17, fontWeight: "700" }}>Cover photo</Text>
          <TouchableOpacity onPress={handleDone} disabled={isSaving} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ minWidth: 44, alignItems: "flex-end" }}>
            {isSaving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={{ color: "#9bd3b4", fontSize: 16, fontWeight: "700" }}>Done</Text>
            )}
          </TouchableOpacity>
        </View>

        <Text
          style={{
            position: "absolute",
            bottom: insets.bottom + 28,
            left: 0,
            right: 0,
            textAlign: "center",
            color: "rgba(255,255,255,0.75)",
            fontSize: 14,
          }}
        >
          Drag to reposition · Pinch to zoom
        </Text>
      </GestureHandlerRootView>
    </Modal>
  );
}
