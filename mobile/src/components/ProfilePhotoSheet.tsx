import React, { useRef } from "react";
import { Modal, Platform, Pressable, StatusBar, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Image from "./CachedImage";
import Text from "./Text";
import SheetModal, { SheetSlide } from "./SheetModal";

/**
 * Tapping your own profile picture opens this sheet (like Facebook):
 * "View profile picture" and "Change profile picture". Styled like the post
 * options sheet (FeedScreen) — handle bar, title + subtitle rows.
 */
export function ProfilePhotoSheet({
  visible,
  hasPhoto,
  onClose,
  onView,
  onChange,
  kind = "profile",
}: {
  /** Which photo the sheet is for — only changes the wording. */
  kind?: "profile" | "cover";
  visible: boolean;
  hasPhoto: boolean;
  onClose: () => void;
  onView: () => void;
  onChange: () => void;
}) {
  // iOS can't present a new screen (the photo viewer or the photo picker)
  // while this sheet's modal is still closing — the new screen never appears
  // and the half-closed sheet keeps blocking touches, so the app looks
  // frozen. So a chosen option runs only once the sheet has fully closed:
  // on the modal's onDismiss (iOS), with a timed fallback.
  const pendingAction = useRef<(() => void) | null>(null);
  const runPendingAction = () => {
    const action = pendingAction.current;
    pendingAction.current = null;
    action?.();
  };
  const choose = (action: () => void) => {
    pendingAction.current = action;
    onClose();
    setTimeout(runPendingAction, Platform.OS === "ios" ? 900 : 450);
  };

  const noun = kind === "cover" ? "cover photo" : "profile picture";
  const options = [
    ...(hasPhoto
      ? [{
          key: "view",
          icon: (kind === "cover" ? "image-outline" : "person-circle-outline") as React.ComponentProps<typeof Ionicons>["name"],
          title: `View ${noun}`,
          subtitle: "See your photo full screen",
          onPress: onView,
        }]
      : []),
    {
      key: "change",
      icon: "images-outline" as React.ComponentProps<typeof Ionicons>["name"],
      title: hasPhoto ? `Change ${noun}` : `Add ${noun}`,
      subtitle: kind === "cover" ? "Choose a wide photo from your gallery" : "Choose a photo from your gallery",
      onPress: onChange,
    },
  ];

  return (
    <SheetModal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
      onDismiss={runPendingAction}
    >
      <TouchableOpacity
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
        activeOpacity={1}
        onPress={onClose}
      >
        <SheetSlide className="absolute bottom-0 left-0 right-0 bg-white dark:bg-[#1c1c1e] rounded-t-3xl pb-10">
          <View className="w-10 h-1 bg-gray-200 dark:bg-[#3a3a3c] rounded-full self-center mt-3 mb-4" />
          <Text className="text-xs text-gray-400 dark:text-[#8e8e93] px-5 mb-3 uppercase tracking-widest font-medium">
            {kind === "cover" ? "Cover photo" : "Profile picture"}
          </Text>

          {options.map((option, i) => (
            <TouchableOpacity
              key={option.key}
              className={`flex-row items-center px-5 py-4 ${
                i < options.length - 1 ? "border-b border-gray-50 dark:border-[#2c2c2e]" : ""
              }`}
              onPress={() => choose(option.onPress)}
              accessibilityRole="button"
            >
              <View className="w-10 h-10 items-center justify-center mr-3">
                <Ionicons name={option.icon} size={26} color="#194132" />
              </View>
              <View>
                <Text className="font-semibold text-gray-800 dark:text-[#f2f2f7]">{option.title}</Text>
                <Text className="text-xs text-gray-400 dark:text-[#8e8e93] mt-0.5">{option.subtitle}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </SheetSlide>
      </TouchableOpacity>
    </SheetModal>
  );
}

/** Full-screen view of a profile picture. Tap anywhere or ✕ to close. */
export function ProfilePhotoViewer({
  visible,
  uri,
  name,
  onClose,
  aspectRatio = 1,
}: {
  /** 1 for profile pictures, 3 for cover photos. */
  aspectRatio?: number;
  visible: boolean;
  uri?: string | null;
  name?: string | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible && !!uri} animationType="fade" transparent statusBarTranslucent onRequestClose={onClose}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      <Pressable
        onPress={onClose}
        style={{ flex: 1, backgroundColor: "#000", justifyContent: "center" }}
        accessibilityLabel="Close profile picture"
      >
        <View
          style={{
            position: "absolute",
            top: insets.top + 8,
            left: 16,
            right: 16,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            zIndex: 2,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }} numberOfLines={1}>
            {name || ""}
          </Text>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            style={{
              width: 38, height: 38, borderRadius: 19,
              backgroundColor: "rgba(255,255,255,0.14)",
              alignItems: "center", justifyContent: "center",
            }}
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
        </View>

        {uri ? (
          <Image source={{ uri }} style={{ width: "100%", aspectRatio }} resizeMode="contain" />
        ) : null}
      </Pressable>
    </Modal>
  );
}
