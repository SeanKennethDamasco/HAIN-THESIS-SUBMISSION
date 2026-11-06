import React, { useState } from "react";
import { NativeScrollEvent, NativeSyntheticEvent, TouchableOpacity, View } from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import { TabSafeScrollView } from "./TabSafeScrollView";

/**
 * A post's photos (thumbnail + step photos) in the feed, swiped sideways,
 * with dots that follow the photo being viewed.
 */
export type FeedSlide = { uri: string; label?: string };

const GAP = 10;

export default function FeedPhotoCarousel({
  slides,
  width,
  onPress,
}: {
  slides: FeedSlide[];
  /** Width (and height) of one photo. */
  width: number;
  onPress: () => void;
}) {
  const [index, setIndex] = useState(0);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / (width + GAP));
    const clamped = Math.max(0, Math.min(slides.length - 1, next));
    if (clamped !== index) setIndex(clamped);
  };

  return (
    <View style={{ marginTop: 16 }}>
      <TabSafeScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={width + GAP}
        snapToAlignment="start"
        decelerationRate="fast"
        onScroll={onScroll}
        scrollEventThrottle={32}
        style={{ height: width }}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {slides.map((slide, i) => (
          <TouchableOpacity
            key={i}
            activeOpacity={0.92}
            onPress={onPress}
            style={{
              width,
              height: width,
              borderRadius: 20,
              overflow: "hidden",
              backgroundColor: "#f3f4f6",
              marginRight: i < slides.length - 1 ? GAP : 0,
            }}
          >
            <Image source={{ uri: slide.uri }} style={{ width, height: width }} resizeMode="cover" />
            {slide.label && (
              <View
                style={{
                  position: "absolute",
                  bottom: 0,
                  left: 0,
                  right: 0,
                  backgroundColor: "rgba(0,0,0,0.5)",
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                }}
              >
                <Text style={{ color: "white", fontSize: 12, fontWeight: "600", lineHeight: 17 }} numberOfLines={2}>
                  {slide.label}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </TabSafeScrollView>
      {/* Dots: the photo being viewed is solid */}
      <View style={{ flexDirection: "row", justifyContent: "center", marginTop: 8, gap: 5 }}>
        {slides.map((_, i) => (
          <View
            key={i}
            style={{
              width: 5,
              height: 5,
              borderRadius: 2.5,
              backgroundColor: "#194132",
              opacity: i === index ? 1 : 0.3,
            }}
          />
        ))}
      </View>
    </View>
  );
}
