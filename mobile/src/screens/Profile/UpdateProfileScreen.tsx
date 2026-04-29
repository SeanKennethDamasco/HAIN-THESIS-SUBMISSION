import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Image,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useAuthStore } from "../../store/authStore";
import { uploadApi } from "../../api/uploadApi";
import {
  containsEmoji,
  isSafeStrictText,
  sanitizeMultiSpaceText,
  sanitizeText,
} from "../../utils/validation";

const GENDER_OPTIONS = ["Male", "Female", "Non-binary", "Prefer not to say"];

export default function UpdateProfileScreen() {
  const navigation = useNavigation();
  const { user, updateProfile, isLoading, loadUser } = useAuthStore();

  const [displayName, setDisplayName] = useState(user?.display_name ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [gender, setGender] = useState(user?.gender ?? "");
  const [address, setAddress] = useState(user?.address ?? "");
  const [profileImageUri, setProfileImageUri] = useState<string | null>(
    user?.profile_image_url ?? null,
  );
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(
    user?.profile_image_url ?? null,
  );
  const [genderModalVisible, setGenderModalVisible] = useState(false);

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
      setAddress(user.address ?? "");
      setProfileImageUri(user.profile_image_url ?? null);
      setUploadedImageUrl(user.profile_image_url ?? null);
    }
  }, [user]);


  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        "Permission required",
        "Please allow access to your photo library to change your profile picture.",
      );
      return;
    }
    

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (result.canceled) return;

    const uri = result.assets[0].uri;
    setProfileImageUri(uri);
    setIsUploadingImage(true);

    try {
      const uploaded = await uploadApi.uploadProfileImage(uri);
      setUploadedImageUrl(uploaded.url);
    } catch {
      Alert.alert("Upload failed", "Could not upload profile image. Please try again.");
      setProfileImageUri(user?.profile_image_url ?? null);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleSave = async () => {
    const sanitizedDisplayName = sanitizeMultiSpaceText(displayName);
    const sanitizedBio = sanitizeText(bio);
    const sanitizedAddress = sanitizeMultiSpaceText(address);

    if (!sanitizedDisplayName) {
      Alert.alert("Validation", "Display name is required.");
      return;
    }
    if (containsEmoji(sanitizedDisplayName)) {
      Alert.alert("Invalid Name", "Emojis are not accepted in the display name.");
      return;
    }
    if (!isSafeStrictText(sanitizedDisplayName)) {
      Alert.alert("Invalid Name", "Display name contains unsupported characters.");
      return;
    }

    try {
      await updateProfile({
        displayName: sanitizedDisplayName,
        bio: sanitizedBio || undefined,
        gender: gender || undefined,
        address: sanitizedAddress || undefined,
        profileImageUrl: uploadedImageUrl ?? undefined,
      });
      Alert.alert("Success", "Profile updated successfully.");
    } catch (error: any) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to update profile. Please try again.",
      );
    }
  };

  const isChanged =
    displayName !== (user?.display_name ?? "") ||
    bio !== (user?.bio ?? "") ||
    gender !== (user?.gender ?? "") ||
    address !== (user?.address ?? "") ||
    uploadedImageUrl !== (user?.profile_image_url ?? null);

  const genderLabel =
    GENDER_OPTIONS.find((o) => o.toLowerCase() === gender.toLowerCase()) ||
    "Select gender";

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View
        className="flex-row items-center justify-between px-5"
        style={{
          paddingVertical: 14,
          backgroundColor: "#F9FAFB",
          borderBottomWidth: 1,
          borderBottomColor: "#e5e7eb",
        }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="p-2 -ml-2">
          <Ionicons name="chevron-back" size={26} color="#194132" />
        </TouchableOpacity>
        <View style={{ position: "absolute", left: 0, right: 0, alignItems: "center" }} pointerEvents="none">
          <Text className="text-lg font-bold text-[#194132]">Edit Profile</Text>
        </View>
        <TouchableOpacity
          onPress={handleSave}
          disabled={isLoading || isUploadingImage || !isChanged}
          className={`px-4 py-2 rounded-xl ${
            isLoading || isUploadingImage || !isChanged ? "bg-gray-300" : "bg-[#194132]"
          }`}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color="white" />
          ) : (
            <Text
              className={`font-semibold text-sm ${
                isLoading || isUploadingImage || !isChanged ? "text-gray-500" : "text-white"
              }`}
            >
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
          contentContainerStyle={{ paddingBottom: 60 }}
        >
          {/* Avatar section */}
          <View className="items-center mt-8 mb-8">
            <TouchableOpacity onPress={pickImage} disabled={isUploadingImage} className="relative">
              <View className="w-28 h-28 rounded-full bg-[#194132] overflow-hidden items-center justify-center shadow-md">
                {profileImageUri ? (
                  <Image
                    source={{ uri: profileImageUri }}
                    className="w-full h-full"
                    resizeMode="cover"
                  />
                ) : (
                  <Text className="text-5xl font-bold text-white">
                    {user?.display_name?.charAt(0).toUpperCase() ||
                      user?.username?.charAt(0).toUpperCase() ||
                      "U"}
                  </Text>
                )}
              </View>
              <View className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[#E8763A] items-center justify-center border-2 border-white shadow">
                {isUploadingImage ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Ionicons name="camera" size={16} color="white" />
                )}
              </View>
            </TouchableOpacity>
            <Text className="mt-3 text-sm text-gray-500">
              {isUploadingImage ? "Uploading..." : "Tap to change photo"}
            </Text>
          </View>

          {/* Form */}
          <View className="px-5 gap-5">
            {/* Display Name */}
            <View>
              <Text className="text-sm font-semibold text-gray-700 mb-2">
                Display Name <Text className="text-red-500">*</Text>
              </Text>
              <View className="flex-row items-center bg-white rounded-xl border border-gray-200 px-4 shadow-sm">
                <Ionicons name="person-outline" size={20} color="#9ca3af" />
                <TextInput
                  className="flex-1 h-14 text-base text-gray-800 ml-3"
                  placeholder="Enter display name"
                  placeholderTextColor="#9ca3af"
                  value={displayName}
                  onChangeText={(text) => {
                    const filtered = text.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FEFF}]/gu, "");
                    setDisplayName(filtered);
                  }}
                  editable={!isLoading}
                  maxLength={50}
                />
              </View>
            </View>

            {/* Bio */}
            <View>
              <Text className="text-sm font-semibold text-gray-700 mb-2">Bio</Text>
              <View className="bg-white rounded-xl border border-gray-200 px-4 py-3 shadow-sm">
                <TextInput
                  className="text-base text-gray-800"
                  placeholder="Tell others about yourself..."
                  placeholderTextColor="#9ca3af"
                  value={bio}
                  onChangeText={setBio}
                  multiline
                  numberOfLines={4}
                  style={{ minHeight: 100, textAlignVertical: "top" }}
                  editable={!isLoading}
                  maxLength={160}
                />
                <Text className="text-xs text-gray-400 text-right mt-1">
                  {bio.length}/160
                </Text>
              </View>
            </View>

            {/* Gender Dropdown */}
            <View>
              <Text className="text-sm font-semibold text-gray-700 mb-2">Gender</Text>
              <TouchableOpacity
                onPress={() => setGenderModalVisible((v) => !v)}
                disabled={isLoading}
                className={`flex-row items-center bg-white px-4 h-14 shadow-sm border border-gray-200 ${
                  genderModalVisible ? "rounded-t-xl" : "rounded-xl"
                }`}
              >
                <Text
                  className={`flex-1 text-base ml-3 ${
                    gender ? "text-gray-800" : "text-gray-400"
                  }`}
                >
                  {genderLabel}
                </Text>
                <Ionicons
                  name={genderModalVisible ? "chevron-up" : "chevron-down"}
                  size={18}
                  color="#9ca3af"
                />
              </TouchableOpacity>

              {genderModalVisible && (
                <View className="bg-white border border-t-0 border-gray-200 rounded-b-xl overflow-hidden shadow-sm">
                  {GENDER_OPTIONS.map((option, index) => {
                    const selected = gender.toLowerCase() === option.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={option}
                        onPress={() => {
                          setGender(selected ? "" : option.toLowerCase());
                          setGenderModalVisible(false);
                        }}
                        className={`flex-row items-center px-4 py-4 ${
                          index < GENDER_OPTIONS.length - 1
                            ? "border-b border-gray-100"
                            : ""
                        } ${selected ? "bg-[#EEF8F5]" : "bg-white"}`}
                      >
                        <Text
                          className={`flex-1 text-base ${
                            selected
                              ? "text-[#194132] font-semibold"
                              : "text-gray-700"
                          }`}
                        >
                          {option}
                        </Text>
                        {selected && (
                          <Ionicons name="checkmark-circle" size={20} color="#194132" />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Address */}
            <View>
              <Text className="text-sm font-semibold text-gray-700 mb-2">Address</Text>
              <View className="flex-row items-center bg-white rounded-xl border border-gray-200 px-4 shadow-sm">
                <Ionicons name="location-outline" size={20} color="#9ca3af" />
                <TextInput
                  className="flex-1 h-14 text-base text-gray-800 ml-3"
                  placeholder="City, Country"
                  placeholderTextColor="#9ca3af"
                  value={address}
                  onChangeText={setAddress}
                  editable={!isLoading}
                  maxLength={100}
                />
              </View>
            </View>

            {/* Read-only info */}
            <View className="bg-white mb-20 rounded-xl border border-gray-100 px-4 py-4 shadow-sm gap-3">
              <Text className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">
                Account Info
              </Text>
              <InfoRow icon="at-outline" label="Username" value={user?.username ?? ""} />
              <InfoRow icon="mail-outline" label="Email" value={user?.email ?? ""} />
              <InfoRow
                icon="shield-checkmark-outline"
                label="Subscription"
                value={user?.subscription_tier ?? "Free"}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  value: string;
}) {
  return (
    <View className="flex-row items-center">
      <Ionicons name={icon} size={18} color="#9ca3af" />
      <Text className="text-sm text-gray-400 ml-3 w-24">{label}</Text>
      <Text className="flex-1 text-sm text-gray-700 font-medium" numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
