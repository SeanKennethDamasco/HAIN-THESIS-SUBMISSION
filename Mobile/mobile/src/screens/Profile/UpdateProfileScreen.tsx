import React, { useState, useEffect } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
  ActivityIndicator,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import SheetModal, { SheetSlide } from "../../components/SheetModal";
import CoverCropper, { CropSource } from "../../components/CoverCropper";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useAuthStore } from "../../store/authStore";
import { uploadApi } from "../../api/uploadApi";
import { useTheme } from "../../hooks/useTheme";
import {
  GENDER_OPTIONS,
  getDisplayNameValidationError,
  sanitizeDisplayNameInput,
  sanitizeProfileBioInput,
} from "../../utils/validation";
import { hainAlert } from "../../components/hainAlert";

const BRAND = "#194132";
const AVATAR = 96;
const BIO_MAX = 160;

/**
 * Edit profile, laid out like the edit screens on Instagram / Threads:
 * Cancel · Edit profile · Save, the cover and profile picture on top, then a
 * plain list of label/value rows separated by hairlines.
 */
export default function UpdateProfileScreen() {
  const navigation = useNavigation();
  const theme = useTheme();
  const { user, updateProfile, isLoading, loadUser } = useAuthStore();

  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [gender, setGender] = useState(user?.gender ?? "");
  const [profileImageUri, setProfileImageUri] = useState<string | null>(
    user?.profile_image_url ?? null,
  );
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(
    user?.profile_image_url ?? null,
  );
  const [coverImageUri, setCoverImageUri] = useState<string | null>(user?.cover_image_url ?? null);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [uploadedCoverUrl, setUploadedCoverUrl] = useState<string | null>(
    user?.cover_image_url ?? null,
  );
  const [genderSheetVisible, setGenderSheetVisible] = useState(false);
  const [coverToCrop, setCoverToCrop] = useState<CropSource | null>(null);

  // Fetch fresh user data from server on mount
  useEffect(() => {
    loadUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync form fields whenever user data loads or changes
  useEffect(() => {
    if (user) {
      setDisplayName(user.display_name ?? "");
      setBio(user.bio ?? "");
      setGender(user.gender ?? "");
      setProfileImageUri(user.profile_image_url ?? null);
      setUploadedImageUrl(user.profile_image_url ?? null);
      setCoverImageUri(user.cover_image_url ?? null);
      setUploadedCoverUrl(user.cover_image_url ?? null);
    }
  }, [user]);

  // Picks a photo and uploads it right away; it's saved to the profile on Save.
  const pickPhoto = async (kind: "profile" | "cover") => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      hainAlert(
        "Permission required",
        `Please allow access to your photo library to change your ${kind === "cover" ? "cover photo" : "profile picture"}.`,
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      // Profile pictures use the system's square crop. Covers go to our own
      // 3:1 cropper (drag + pinch) — iOS's crop tool can only do squares.
      allowsEditing: kind === "profile",
      aspect: [1, 1],
      quality: kind === "cover" ? 1 : 0.8,
    });
    if (result.canceled) return;

    const asset = result.assets[0];
    if (kind === "cover") {
      // Let the picker finish closing before the cropper opens (iOS).
      setTimeout(() => setCoverToCrop({ uri: asset.uri, width: asset.width, height: asset.height }), 350);
      return;
    }

    const uri = asset.uri;
    setProfileImageUri(uri);
    setIsUploadingImage(true);
    try {
      const uploaded = await uploadApi.uploadProfileImage(uri);
      setUploadedImageUrl(uploaded.url);
    } catch (err) {
      console.warn("Profile picture upload failed:", err);
      hainAlert("Upload failed", "Could not upload profile image. Please try again.");
      setProfileImageUri(user?.profile_image_url ?? null);
    } finally {
      setIsUploadingImage(false);
    }
  };

  // Uploads the cropped cover right away; it's saved to the profile on Save.
  const uploadCroppedCover = async (uri: string) => {
    setCoverImageUri(uri);
    setIsUploadingCover(true);
    try {
      const uploaded = await uploadApi.uploadCoverImage(uri);
      setUploadedCoverUrl(uploaded.url);
    } catch (err) {
      console.warn("Cover upload failed:", err);
      hainAlert("Upload failed", "Could not upload your cover photo. Please try again.");
      setCoverImageUri(user?.cover_image_url ?? null);
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleSave = async () => {
    const sanitizedDisplayName = sanitizeDisplayNameInput(displayName);
    const sanitizedBio = sanitizeProfileBioInput(bio);
    const displayNameError = getDisplayNameValidationError(sanitizedDisplayName);

    if (displayNameError) {
      hainAlert("Validation", displayNameError);
      return;
    }

    try {
      await updateProfile({
        displayName: sanitizedDisplayName,
        bio: sanitizedBio || undefined,
        gender: gender || undefined,
        profileImageUrl: uploadedImageUrl ?? undefined,
        coverImageUrl: uploadedCoverUrl ?? undefined,
      });
      hainAlert("Success", "Profile updated successfully.");
    } catch (error: any) {
      hainAlert(
        "Error",
        error.response?.data?.error || "Failed to update profile. Please try again.",
      );
    }
  };

  const isChanged =
    displayName !== (user?.display_name ?? "") ||
    bio !== (user?.bio ?? "") ||
    gender !== (user?.gender ?? "") ||
    uploadedImageUrl !== (user?.profile_image_url ?? null) ||
    uploadedCoverUrl !== (user?.cover_image_url ?? null);

  const isBusy = isLoading || isUploadingImage || isUploadingCover;
  const canSave = isChanged && !isBusy;

  const genderLabel =
    GENDER_OPTIONS.find((o) => o.toLowerCase() === gender.toLowerCase()) || "";

  const hairline = theme.isDark ? "#2c2c2e" : "#ECEEF0";
  // Empty cover: the same dark grey as the Meal Plan buttons.
  const coverPlaceholder = "#252525";
  const linkColor = theme.isDark ? "#9bbaa9" : BRAND;
  const initial =
    user?.display_name?.charAt(0).toUpperCase() || user?.username?.charAt(0).toUpperCase() || "U";

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top"]}>
      {/* Header: Cancel · Edit profile · Save */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 16,
          height: 52,
          borderBottomWidth: 1,
          borderBottomColor: hairline,
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
        >
          <Text style={{ fontSize: 16, color: theme.text }}>Cancel</Text>
        </TouchableOpacity>
        <View style={{ position: "absolute", left: 0, right: 0, alignItems: "center" }} pointerEvents="none">
          <Text style={{ fontSize: 17, fontWeight: "700", color: theme.text }}>Edit profile</Text>
        </View>
        <TouchableOpacity
          onPress={handleSave}
          disabled={!canSave}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          style={{ minWidth: 44, alignItems: "flex-end" }}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color={linkColor} />
          ) : (
            <Text style={{ fontSize: 16, fontWeight: "700", color: canSave ? linkColor : theme.textFaint }}>
              Save
            </Text>
          )}
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 48 }}
        >
          {/* Cover + profile picture */}
          <View>
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => pickPhoto("cover")}
              disabled={isUploadingCover}
              accessibilityLabel="Change cover photo"
              style={{ width: "100%", aspectRatio: 3, backgroundColor: coverPlaceholder, overflow: "hidden" }}
            >
              {coverImageUri ? (
                <Image source={{ uri: coverImageUri }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              ) : null}
              <View
                style={{
                  position: "absolute",
                  right: 12,
                  bottom: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  height: 32,
                  paddingHorizontal: 12,
                  borderRadius: 16,
                  backgroundColor: "rgba(0,0,0,0.5)",
                }}
              >
                {isUploadingCover ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Ionicons name="camera" size={15} color="#fff" />
                )}
                <Text style={{ fontSize: 13, fontWeight: "600", color: "#fff" }}>
                  {coverImageUri ? "Edit cover" : "Add cover"}
                </Text>
              </View>
            </TouchableOpacity>

            <View style={{ alignItems: "center", marginTop: -AVATAR / 2 }}>
              <TouchableOpacity
                onPress={() => pickPhoto("profile")}
                disabled={isUploadingImage}
                activeOpacity={0.85}
                accessibilityLabel="Change profile picture"
                style={{
                  width: AVATAR,
                  height: AVATAR,
                  borderRadius: AVATAR / 2,
                  borderWidth: 4,
                  borderColor: theme.bg,
                  backgroundColor: BRAND,
                  overflow: "hidden",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {profileImageUri ? (
                  <Image source={{ uri: profileImageUri }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                ) : (
                  <Text style={{ fontSize: 38, fontWeight: "700", color: "#fff" }}>{initial}</Text>
                )}
                {isUploadingImage && (
                  <View
                    style={{
                      position: "absolute",
                      top: 0, left: 0, right: 0, bottom: 0,
                      backgroundColor: "rgba(0,0,0,0.35)",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <ActivityIndicator color="#fff" />
                  </View>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => pickPhoto("profile")}
                disabled={isUploadingImage}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{ marginTop: 10 }}
              >
                <Text style={{ fontSize: 14, fontWeight: "600", color: linkColor }}>
                  {isUploadingImage ? "Uploading…" : "Edit picture"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Profile fields */}
          <View style={{ marginTop: 20, borderTopWidth: 1, borderTopColor: hairline }}>
            <FieldRow label="Name" hairline={hairline} theme={theme}>
              <TextInput
                style={{ flex: 1, fontSize: 16, color: theme.text, paddingVertical: 14 }}
                placeholder="Your name"
                placeholderTextColor={theme.textFaint}
                value={displayName}
                onChangeText={(value) => setDisplayName(sanitizeDisplayNameInput(value))}
                editable={!isLoading}
                maxLength={50}
              />
            </FieldRow>

            <FieldRow label="Bio" hairline={hairline} theme={theme} alignTop>
              <View style={{ flex: 1, paddingVertical: 12 }}>
                <TextInput
                  style={{ fontSize: 16, color: theme.text, minHeight: 66, textAlignVertical: "top", padding: 0 }}
                  placeholder="Tell people about yourself"
                  placeholderTextColor={theme.textFaint}
                  value={bio}
                  onChangeText={(value) => setBio(sanitizeProfileBioInput(value))}
                  multiline
                  editable={!isLoading}
                  maxLength={BIO_MAX}
                />
                <Text
                  style={{
                    fontSize: 12,
                    color: bio.length >= BIO_MAX ? "#CD6C37" : theme.textFaint,
                    textAlign: "right",
                    marginTop: 4,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {bio.length}/{BIO_MAX}
                </Text>
              </View>
            </FieldRow>

            <FieldRow label="Gender" hairline={hairline} theme={theme}>
              <TouchableOpacity
                onPress={() => setGenderSheetVisible(true)}
                disabled={isLoading}
                style={{ flex: 1, flexDirection: "row", alignItems: "center", paddingVertical: 14 }}
                accessibilityRole="button"
              >
                <Text style={{ flex: 1, fontSize: 16, color: genderLabel ? theme.text : theme.textFaint }}>
                  {genderLabel || "Select"}
                </Text>
                <Ionicons name="chevron-forward" size={18} color={theme.textFaint} />
              </TouchableOpacity>
            </FieldRow>
          </View>

          {/* Private information (read-only) */}
          <Text
            style={{
              fontSize: 13,
              fontWeight: "600",
              color: theme.textMuted,
              paddingHorizontal: 16,
              marginTop: 28,
              marginBottom: 6,
            }}
          >
            Private information
          </Text>
          <View style={{ borderTopWidth: 1, borderTopColor: hairline }}>
            <InfoRow label="Username" value={user?.username ? `@${user.username}` : "—"} hairline={hairline} theme={theme} />
            <InfoRow label="Email" value={user?.email ?? "—"} hairline={hairline} theme={theme} />
            <InfoRow
              label="Plan"
              value={(user?.subscription_tier ?? "free").replace(/^\w/, (c) => c.toUpperCase())}
              hairline={hairline}
              theme={theme}
            />
          </View>
          <Text style={{ fontSize: 12, color: theme.textFaint, paddingHorizontal: 16, marginTop: 8, lineHeight: 17 }}>
            Your email isn't shown on your public profile.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <CoverCropper
        source={coverToCrop}
        onCancel={() => setCoverToCrop(null)}
        onDone={(uri) => {
          setCoverToCrop(null);
          uploadCroppedCover(uri);
        }}
      />

      {/* Gender picker */}
      <SheetModal
        visible={genderSheetVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setGenderSheetVisible(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }}
          activeOpacity={1}
          onPress={() => setGenderSheetVisible(false)}
        >
          <SheetSlide
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: theme.bgCard,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              paddingBottom: 34,
            }}
          >
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: hairline, alignSelf: "center", marginTop: 10 }} />
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.text, textAlign: "center", marginTop: 14, marginBottom: 8 }}>
              Gender
            </Text>
            {GENDER_OPTIONS.map((option) => {
              const selected = gender.toLowerCase() === option.toLowerCase();
              return (
                <TouchableOpacity
                  key={option}
                  onPress={() => {
                    setGender(selected ? "" : option.toLowerCase());
                    setGenderSheetVisible(false);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingHorizontal: 20,
                    height: 52,
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={{ flex: 1, fontSize: 16, color: theme.text, fontWeight: selected ? "600" : "400" }}>
                    {option}
                  </Text>
                  {selected && <Ionicons name="checkmark" size={22} color={linkColor} />}
                </TouchableOpacity>
              );
            })}
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>
    </SafeAreaView>
  );
}

/** One editable row: fixed-width label on the left, the input on the right. */
function FieldRow({
  label,
  children,
  hairline,
  theme,
  alignTop,
}: {
  label: string;
  children: React.ReactNode;
  hairline: string;
  theme: ReturnType<typeof useTheme>;
  alignTop?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: alignTop ? "flex-start" : "center",
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: hairline,
      }}
    >
      <Text
        style={{
          width: 84,
          fontSize: 16,
          fontWeight: "500",
          color: theme.text,
          paddingTop: alignTop ? 12 : 0,
        }}
      >
        {label}
      </Text>
      {children}
    </View>
  );
}

/** Read-only account detail: label left, value right. */
function InfoRow({
  label,
  value,
  hairline,
  theme,
}: {
  label: string;
  value: string;
  hairline: string;
  theme: ReturnType<typeof useTheme>;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 16,
        height: 50,
        borderBottomWidth: 1,
        borderBottomColor: hairline,
      }}
    >
      <Text style={{ width: 84, fontSize: 16, fontWeight: "500", color: theme.text }}>{label}</Text>
      <Text style={{ flex: 1, fontSize: 16, color: theme.textMuted }} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
