import React, { useEffect, useRef } from "react";
import {
  View,
  TouchableOpacity,
  Modal,
  Animated,
  TouchableWithoutFeedback,
  Linking,
} from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import * as Clipboard from "expo-clipboard";
import { FeedPost } from "../api/feedApi";

const POST_BASE_URL = "https://hain.app/posts";

function generatePostLink(postId: string): string {
  return `${POST_BASE_URL}/${postId}`;
}

interface SocialApp {
  key: string;
  label: string;
  icon: ReturnType<typeof require>;
  urlScheme: string;
  fallbackUrl: string;
}

const SOCIAL_APPS: SocialApp[] = [
  {
    key: "facebook",
    label: "Facebook",
    icon: require("../../assets/images/facebook-feed.png"),
    urlScheme: "fb://",
    fallbackUrl: "https://www.facebook.com",
  },
  {
    key: "messenger",
    label: "Messenger",
    icon: require("../../assets/images/messenger-feed.png"),
    urlScheme: "fb-messenger://",
    fallbackUrl: "https://www.messenger.com",
  },
  {
    key: "tiktok",
    label: "TikTok",
    icon: require("../../assets/images/tiktok-feed.png"),
    urlScheme: "snssdk1233://",
    fallbackUrl: "https://www.tiktok.com",
  },
  {
    key: "instagram",
    label: "Instagram",
    icon: require("../../assets/images/instagram-feed.png"),
    urlScheme: "instagram://",
    fallbackUrl: "https://www.instagram.com",
  },
];

interface ShareBottomSheetProps {
  post: FeedPost | null;
  visible: boolean;
  onDismiss: () => void;
  onToast: (message: string) => void;
}

const ShareBottomSheet: React.FC<ShareBottomSheetProps> = ({
  post,
  visible,
  onDismiss,
  onToast,
}) => {
  const slideAnim = useRef(new Animated.Value(320)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        tension: 68,
        friction: 12,
      }).start();
    } else {
      Animated.timing(slideAnim, {
        toValue: 320,
        duration: 220,
        useNativeDriver: true,
      }).start();
    }
  }, [visible, slideAnim]);

  const getPostLink = (): string => {
    if (!post) return "";
    return generatePostLink(post.id);
  };

  const handleCopyLink = async () => {
    const link = getPostLink();
    try {
      await Clipboard.setStringAsync(link);
      onToast("Link copied to clipboard!");
    } catch {
      onToast("Failed to copy link.");
    }
    onDismiss();
  };

  const handleSocialApp = async (app: SocialApp) => {
    const link = getPostLink();
    try {
      await Clipboard.setStringAsync(link);
    } catch {}
    onToast(`Opening ${app.label}... Paste the link to share!`);
    onDismiss();
    setTimeout(async () => {
      const canOpen = await Linking.canOpenURL(app.urlScheme).catch(() => false);
      await Linking.openURL(canOpen ? app.urlScheme : app.fallbackUrl).catch(() => {});
    }, 400);
  };

  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={onDismiss}
      statusBarTranslucent
    >
      <TouchableWithoutFeedback onPress={onDismiss}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "flex-end" }}>
          <TouchableWithoutFeedback>
            <Animated.View
              style={{
                transform: [{ translateY: slideAnim }],
                backgroundColor: "white",
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                paddingHorizontal: 24,
                paddingTop: 16,
                paddingBottom: 36,
              }}
            >
              {/* Drag handle */}
              <View
                style={{
                  width: 40,
                  height: 4,
                  backgroundColor: "#e5e7eb",
                  borderRadius: 2,
                  alignSelf: "center",
                  marginBottom: 20,
                }}
              />

              <Text
                style={{
                  fontSize: 17,
                  fontWeight: "700",
                  color: "#111827",
                  marginBottom: 20,
                }}
              >
                Share Post
              </Text>

              {/* Copy Link */}
              <TouchableOpacity
                onPress={handleCopyLink}
                activeOpacity={0.7}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: "#f0fdf4",
                  borderRadius: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  marginBottom: 24,
                }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: "#dcfce7",
                    alignItems: "center",
                    justifyContent: "center",
                    marginRight: 14,
                  }}
                >
                  <Image
                    source={require("../../assets/images/link-feed.png")}
                    style={{ width: 24, height: 24 }}
                    resizeMode="contain"
                  />
                </View>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>
                    Copy Link
                  </Text>
                  <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>
                    Copy the post link to clipboard
                  </Text>
                </View>
              </TouchableOpacity>

              {/* Section label */}
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: "#9ca3af",
                  textTransform: "uppercase",
                  letterSpacing: 0.8,
                  marginBottom: 16,
                }}
              >
                Share via
              </Text>

              {/* Social app icons */}
              <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
                {SOCIAL_APPS.map((app) => (
                  <TouchableOpacity
                    key={app.key}
                    onPress={() => handleSocialApp(app)}
                    activeOpacity={0.7}
                    style={{ alignItems: "center" }}
                  >
                    <View
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: 28,
                        backgroundColor: "#f0fdf4",
                        alignItems: "center",
                        justifyContent: "center",
                        marginBottom: 8,
                      }}
                    >
                      <Image
                        source={app.icon}
                        style={{ width: 30, height: 30 }}
                        resizeMode="contain"
                      />
                    </View>
                    <Text style={{ fontSize: 12, color: "#6b7280" }}>{app.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Animated.View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

export default ShareBottomSheet;
