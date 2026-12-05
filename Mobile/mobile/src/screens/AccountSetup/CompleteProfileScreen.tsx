import React, { useState } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Platform,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useProfileSetupStore } from "../../store/profileSetupStore";
import { useAuthStore } from "../../store/authStore";
import {
  getDisplayNameValidationError,
  sanitizeDisplayNameInput,
  sanitizeProfileBioInput,
} from "../../utils/validation";
import { hainAlert } from "../../components/hainAlert";

const TOTAL_STEPS = 6;
const CURRENT_STEP = 6;

const CompleteProfileScreen = () => {
  const navigation = useNavigation();
  const profileStore = useProfileSetupStore();
  const { completeProfile, isLoading } = useAuthStore();

  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");

  // Convert MM/DD/YYYY to YYYY-MM-DD for PostgreSQL
  const formatDateForDB = (dateStr: string): string | undefined => {
    if (!dateStr) return undefined;
    const parts = dateStr.split("/");
    if (parts.length === 3) {
      const [mm, dd, yyyy] = parts;
      return `${yyyy}-${mm}-${dd}`;
    }
    return undefined;
  };

  const handleFinish = async () => {
    const sanitizedDisplayName = sanitizeDisplayNameInput(displayName);
    const sanitizedBio = sanitizeProfileBioInput(bio);
    const displayNameError =
      getDisplayNameValidationError(sanitizedDisplayName);

    if (displayNameError) {
      hainAlert("Error", displayNameError);
      return;
    }

    profileStore.setProfile({
      displayName: sanitizedDisplayName,
      bio: sanitizedBio,
      profileImageUrl: "",
    });

    try {
      await completeProfile({
        preferredLanguage: profileStore.preferredLanguage.join(","),
        dateOfBirth: formatDateForDB(profileStore.dateOfBirth),
        gender: profileStore.gender || undefined,
        interests: profileStore.interests,
        foodPreferences: profileStore.foodPreferences,
        displayName: sanitizedDisplayName || undefined,
        bio: sanitizedBio || undefined,
        profileImageUrl: undefined,
      });
      profileStore.reset();
    } catch (error: any) {
      hainAlert(
        "Error",
        error.message || "Failed to complete profile. Please try again.",
      );
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-white"
    >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header: Logo + Previous */}
        <View className="pt-14 pb-2 px-5 flex-row items-center justify-between">
          <View className="flex-row items-center">
            <Image
              source={require("../../../assets/images/hain_logo.png")}
              style={{ width: 36, height: 36 }}
              resizeMode="contain"
            />
            <Text className="text-xl font-bold text-primary-800 ml-2 tracking-wide">
              HAIN
            </Text>
          </View>
          <TouchableOpacity
            className="flex-row items-center"
            onPress={() => navigation.goBack()}
          >
            <Ionicons name="chevron-back" size={18} color="#f59e0b" />
            <Text className="text-amber-500 text-sm font-medium">Previous</Text>
          </TouchableOpacity>
        </View>

        {/* Title */}
        <View className="px-5 mt-2 mb-1">
          <Text className="text-base font-bold text-gray-800">
            Complete your profile
          </Text>
        </View>

        {/* Segmented Progress Bar */}
        <View className="flex-row px-5 mt-2 mb-6 gap-1">
          {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
            <View
              key={i}
              className={`flex-1 h-2 rounded-full ${
                i < CURRENT_STEP ? "bg-primary-500" : "bg-gray-200"
              }`}
            />
          ))}
        </View>

        {/* Content */}
        <View className="flex-1 px-5">
          <Text className="text-sm text-gray-500 mb-6">
            Add a display name and bio so others can get to know you.
          </Text>

          {/* Profile Photo Placeholder */}
          <View className="items-center mb-6">
            <View className="w-24 h-24 rounded-full bg-gray-200 justify-center items-center">
              <Ionicons name="camera-outline" size={32} color="#9ca3af" />
            </View>
            <Text className="text-sm text-gray-500 mt-2">Add Photo</Text>
          </View>

          {/* Display Name */}
          <View className="mb-5">
            <Text className="text-sm font-semibold text-gray-800 mb-2">
              Display Name <Text className="text-red-500">*</Text>
            </Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
              <Ionicons
                name="person-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800"
                placeholder="Enter a display name"
                placeholderTextColor="#9ca3af"
                value={displayName}
                onChangeText={(value) =>
                  setDisplayName(sanitizeDisplayNameInput(value))
                }
                editable={!isLoading}
                maxLength={50}
              />
            </View>
          </View>

          {/* Bio */}
          <View className="mb-5">
            <Text className="text-sm font-semibold text-gray-800 mb-2">
              Bio
            </Text>
            <View className="bg-gray-50 rounded-xl border border-gray-200 px-4 pt-3">
              <TextInput
                className="text-base text-gray-800"
                placeholder="Tell us about yourself..."
                placeholderTextColor="#9ca3af"
                value={bio}
                onChangeText={(value) => setBio(sanitizeProfileBioInput(value))}
                multiline
                numberOfLines={4}
                style={{ minHeight: 100, textAlignVertical: "top" }}
                editable={!isLoading}
                maxLength={160}
              />
            </View>
          </View>
        </View>

        {/* Bottom Button */}
        <View className="px-5 pb-10 pt-4">
          <TouchableOpacity
            className={`rounded-xl py-4 items-center ${
              isLoading ? "bg-amber-400 opacity-60" : "bg-amber-500"
            }`}
            onPress={handleFinish}
            disabled={isLoading}
          >
            <Text className="text-white text-base font-semibold">
              {isLoading ? "Finishing..." : "Finish"}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default CompleteProfileScreen;
