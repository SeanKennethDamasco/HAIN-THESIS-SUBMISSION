import React from "react";
import { Image as ExpoImage, ImageProps } from "expo-image";
import { cssInterop } from "nativewind";

// Let NativeWind `className` style expo-image, like it does React Native's Image.
cssInterop(ExpoImage, { className: "style" });

type CachedImageProps = ImageProps & { className?: string };

/**
 * Drop-in replacement for React Native's <Image> used across the app.
 * Backed by expo-image, so remote images (feed posts, recipe photos,
 * avatars — all Cloudinary URLs) are cached in memory and on disk: scrolling
 * back, reopening a recipe, or relaunching the app doesn't re-download them.
 * Accepts the same props the app already passes (`source`, `style`,
 * `className`, `resizeMode`, `tintColor`).
 */
const CachedImage = React.forwardRef<ExpoImage, CachedImageProps>((props, ref) => {
  const uri =
    props.source && typeof props.source === "object" && !Array.isArray(props.source)
      ? (props.source as { uri?: string }).uri
      : undefined;

  return (
    <ExpoImage
      ref={ref}
      cachePolicy="memory-disk"
      transition={120}
      // In recycled list rows, don't flash the previous row's image.
      recyclingKey={uri}
      {...props}
    />
  );
});

CachedImage.displayName = "CachedImage";

export default CachedImage;
