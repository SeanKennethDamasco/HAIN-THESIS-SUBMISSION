import React, { useEffect, useState } from "react";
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
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { useProfileSetupStore } from "../../store/profileSetupStore";
import { useAuthStore } from "../../store/authStore";
import {
  AGE_LIMIT_MESSAGE,
  formatBirthdate,
  isOldEnough,
  parseISODate,
} from "../../utils/age";
import { uploadApi } from "../../api/uploadApi";
import {
  GENDER_OPTIONS,
  getDisplayNameValidationError,
  sanitizeDisplayNameInput,
  sanitizeProfileBioInput,
} from "../../utils/validation";
import { DIET_OPTIONS, isDietDisabled, toggleDiet } from "../../constants/dietaryOptions";
import { ALL_INTERESTS, INTEREST_GROUPS } from "../../constants/interestOptions";
import { hainAlert } from "../../components/hainAlert";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
const TOTAL_STEPS = 6;

const Allergens = [
  "Milk",
  "Egg",
  "Fish",
  "Shellfish",
  "Tree Nuts",
  "Peanuts",
  "Wheat",
  "Soybean",
  "None",
];

const STEP_TITLES = [
  "",
  "Tell us about yourself",
  "Your Interests",
  "Dietary Restriction",
  "Allergens",
  "Complete your profile",
];
const ACTIONABLE_STEPS = TOTAL_STEPS - 1;

const AccountSetupScreen = () => {
  const [step, setStep] = useState(0);

  // Step 1 - About You
  // The birthdate was already collected (and age-checked) at Create Account,
  // so it's pre-filled and locked here. Google sign-ups have none yet and
  // pick it in this step instead.
  const signupBirthdate = parseISODate(useAuthStore((s) => s.user?.date_of_birth));
  const birthdateLocked = !!signupBirthdate;
  const [birthdate, setBirthdate] = useState(() =>
    signupBirthdate ? formatBirthdate(signupBirthdate) : "",
  );
  const [birthdateObj, setBirthdateObj] = useState<Date | null>(signupBirthdate);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [gender, setGender] = useState("");
  const isUnderAge = !!birthdateObj && !isOldEnough(birthdateObj);

  // The user can arrive before their profile (with the birthdate) is loaded.
  useEffect(() => {
    if (signupBirthdate && !birthdate) {
      setBirthdate(formatBirthdate(signupBirthdate));
      setBirthdateObj(signupBirthdate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signupBirthdate?.getTime()]);

  // Step 3 - Interests
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);

  // Step 4 - Food Preferences
  const [selectedPrefs, setSelectedPrefs] = useState<string[]>([]);

  // Step 5 - Allergens
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);

  const handleAllergenPress = (item: string) => {
    if (item === "None") {
      setSelectedAllergens(["None"]);
    } else {
      setSelectedAllergens((prev) => {
        const withoutNone = prev.filter((i) => i !== "None");
        return withoutNone.includes(item)
          ? withoutNone.filter((i) => i !== item)
          : [...withoutNone, item];
      });
    }
  };

  // Step 4 - Profile
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [profileImageUri, setProfileImageUri] = useState<string | null>(null);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const profileStore = useProfileSetupStore();
  const { completeProfile, isLoading } = useAuthStore();

  const toggleItem = (
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    item: string,
  ) => {
    setList((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item],
    );
  };

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      hainAlert(
        "Permission required",
        "Please allow access to your photo library to add a profile picture.",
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
    } catch (err) {
      console.error("[ProfileUpload] failed:", err);
      hainAlert(
        "Upload failed",
        "Could not upload profile image. Please try again.",
      );
      setProfileImageUri(null);
    } finally {
      setIsUploadingImage(false);
    }
  };

  // expo-image-picker's native crop UI doesn't offer a rotate control (an
  // iOS platform limitation carried through on Android too), so rotation is
  // handled as a manual post-crop step here.
  const handleRotateImage = async () => {
    if (!profileImageUri || isUploadingImage) return;
    setIsUploadingImage(true);
    try {
      const rotated = await ImageManipulator.manipulateAsync(
        profileImageUri,
        [{ rotate: 90 }],
        { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
      );
      setProfileImageUri(rotated.uri);
      const uploaded = await uploadApi.uploadProfileImage(rotated.uri);
      setUploadedImageUrl(uploaded.url);
    } catch (err) {
      console.error("[ProfileUpload] rotate failed:", err);
      hainAlert("Rotate failed", "Could not rotate the photo. Please try again.");
    } finally {
      setIsUploadingImage(false);
    }
  };

  const canProceed = () => {
    switch (step) {
      case 0:
        return true;
      case 1:
        return birthdate.length > 0 && !isUnderAge && gender.length > 0;
      case 2:
        return selectedInterests.length > 0;
      case 3:
        return selectedPrefs.length > 0;
      case 4:
        return true; // allergens are optional
      case 5:
        return !isUploadingImage;
      default:
        return false;
    }
  };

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

  const handleNext = async () => {
    if (step < TOTAL_STEPS - 1) {
      // Save current step data to store
      if (step === 1)
        profileStore.setAboutYou({ dateOfBirth: birthdate, gender });
      if (step === 2) profileStore.setInterests(selectedInterests);
      if (step === 3) profileStore.setFoodPreferences(selectedPrefs);

      setStep(step + 1);
    } else {
      // Final step - submit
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
          preferredLanguage: undefined,
          dateOfBirth: formatDateForDB(birthdate),
          gender: gender || undefined,
          interests: selectedInterests,
          dietaryRestrictions: selectedPrefs,
          allergens: selectedAllergens.filter((a) => a !== "None"),
          displayName: sanitizedDisplayName || undefined,
          bio: sanitizedBio || undefined,
          profileImageUrl: uploadedImageUrl ?? undefined,
        });
        profileStore.reset();
      } catch (error: any) {
        hainAlert(
          "Error",
          error.response?.data?.error ||
            error.message ||
            "Failed to complete profile. Please try again.",
        );
      }
    }
  };

  const handlePrevious = () => {
    if (step > 0) setStep(step - 1);
  };

  // ---------- Step Content Renderers ----------

  const renderWelcome = () => (
    <View className="flex-1 justify-center items-center px-6">
      <Image
        source={require("../../../assets/images/inoRobot.png")}
        className="mb-4 w-full h-80"
        resizeMode="contain"
      />
      <Text className="text-5xl font-montserrat-bold-italic text-gray-800 text-center mb-4">
        Welcome to Hain!
      </Text>
      <Text className="text-base font-montserrat text-gray-500 text-center mb-2">
        Let&apos;s create your profile to help you find meaningful recipe that
        matches to your taste.
      </Text>
    </View>
  );

  const renderAboutYou = () => (
    <View className="flex-1 px-5">
      <Text className="text-sm font-montserrat text-gray-500 mb-6">
        This helps us personalize your experience.
      </Text>

      <View className="mb-5">
        <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
          What do you want us to call you?{" "}
          <Text className="text-red-500">*</Text>
        </Text>
        <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
          <Ionicons
            name="person-outline"
            size={20}
            color="#9ca3af"
            style={{ marginRight: 12 }}
          />
          <TextInput
            className="flex-1 h-14 text-base font-montserrat text-gray-800"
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

      <View className="mb-5">
        <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
          Birthdate <Text className="text-red-500">*</Text>
        </Text>
        <TouchableOpacity
          className={`flex-row items-center rounded-xl border px-4 h-14 ${
            birthdateLocked
              ? "bg-gray-100 border-gray-200"
              : isUnderAge
                ? "bg-gray-50 border-red-400"
                : "bg-gray-50 border-gray-200"
          }`}
          onPress={() => setShowDatePicker(true)}
          disabled={birthdateLocked}
          activeOpacity={0.7}
        >
          <Ionicons
            name="calendar-outline"
            size={20}
            color="#9ca3af"
            style={{ marginRight: 12 }}
          />
          <Text
            className={`flex-1 font-montserrat text-base ${
              birthdate ? "text-gray-800" : "text-gray-400"
            }`}
          >
            {birthdate || "MM/DD/YYYY"}
          </Text>
          {birthdateLocked && (
            <Ionicons name="lock-closed-outline" size={16} color="#9ca3af" />
          )}
        </TouchableOpacity>
        {birthdateLocked && (
          <Text className="text-xs font-montserrat text-gray-400 mt-1.5">
            From your account sign-up.
          </Text>
        )}
        {isUnderAge && !birthdateLocked && (
          <View className="flex-row items-start mt-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
            <Ionicons name="alert-circle" size={18} color="#dc2626" style={{ marginRight: 8, marginTop: 1 }} />
            <Text className="flex-1 text-sm font-montserrat-medium text-red-600">
              {AGE_LIMIT_MESSAGE}
            </Text>
          </View>
        )}
        {showDatePicker && Platform.OS === "android" && (
          <DateTimePicker
            value={birthdateObj || new Date(2000, 0, 1)}
            mode="date"
            display="default"
            maximumDate={new Date()}
            onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
              setShowDatePicker(false);
              if (selectedDate) {
                setBirthdateObj(selectedDate);
                const mm = String(selectedDate.getMonth() + 1).padStart(2, "0");
                const dd = String(selectedDate.getDate()).padStart(2, "0");
                const yyyy = selectedDate.getFullYear();
                setBirthdate(`${mm}/${dd}/${yyyy}`);
              }
            }}
          />
        )}
        {showDatePicker && Platform.OS === "ios" && (
          <SheetModal transparent animationType="slide">
            <TouchableOpacity
              className="flex-1 bg-black/65"
              activeOpacity={1}
              onPress={() => setShowDatePicker(false)}
            />
            <SheetSlide
              className="bg-white pb-10 items-center"
              style={{ paddingBottom: 40 }}
            >
              <View className="flex-row justify-end w-full px-4 pt-3 pb-1 border-b border-gray-200">
                <TouchableOpacity
                  onPress={() => setShowDatePicker(false)}
                  className="py-2 px-4"
                >
                  <Text className="text-amber-500 text-base font-semibold">
                    Done
                  </Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={birthdateObj || new Date(2000, 0, 1)}
                mode="date"
                display="spinner"
                maximumDate={new Date()}
                style={{ height: 200, alignSelf: "center", width: "100%" }}
                textColor="#000000"
                themeVariant="light"
                onChange={(
                  _event: DateTimePickerEvent,
                  selectedDate?: Date,
                ) => {
                  if (selectedDate) {
                    setBirthdateObj(selectedDate);
                    const mm = String(selectedDate.getMonth() + 1).padStart(
                      2,
                      "0",
                    );
                    const dd = String(selectedDate.getDate()).padStart(2, "0");
                    const yyyy = selectedDate.getFullYear();
                    setBirthdate(`${mm}/${dd}/${yyyy}`);
                  }
                }}
              />
            </SheetSlide>
          </SheetModal>
        )}
      </View>

      <View className="mb-5">
        <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
          Gender <Text className="text-red-500">*</Text>
        </Text>
        <View className="flex-row flex-wrap gap-3">
          {GENDER_OPTIONS.map((g, index) => {
            const isSelected = gender === g;
            const isLastOddItem =
              GENDER_OPTIONS.length % 2 === 1 &&
              index === GENDER_OPTIONS.length - 1;
            return (
              <TouchableOpacity
                key={g}
                className={`py-4 rounded-xl border items-center ${
                  isSelected
                    ? "border-primary-500 bg-primary-50"
                    : "border-gray-200 bg-gray-50"
                }`}
                style={{ width: isLastOddItem ? "100%" : "48%" }}
                onPress={() => setGender(g)}
              >
                <Text
                  className={`text-base font-montserrat-medium ${
                    isSelected ? "text-primary-700" : "text-gray-600"
                  }`}
                >
                  {g}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </View>
  );

  const allInterestsSelected = ALL_INTERESTS.every((i) => selectedInterests.includes(i));

  const renderInterests = () => (
    <View className="flex-1 px-5">
      <Text className="text-sm font-montserrat text-gray-500 mb-6">
        Select topics you&apos;re interested in so we can recommend great
        recipes.
      </Text>
      <TouchableOpacity
        className={`flex-row items-center p-4 rounded-xl border mb-4 ${
          allInterestsSelected ? "border-primary-500 bg-primary-50" : "border-gray-200 bg-gray-50"
        }`}
        onPress={() => setSelectedInterests(allInterestsSelected ? [] : [...ALL_INTERESTS])}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: allInterestsSelected }}
      >
        <View
          className={`w-6 h-6 rounded border-2 mr-3 justify-center items-center ${
            allInterestsSelected ? "bg-primary-500 border-primary-500" : "border-gray-300"
          }`}
        >
          {allInterestsSelected && <Ionicons name="checkmark" size={16} color="#fff" />}
        </View>
        <Text className="text-base font-montserrat-semibold text-gray-800">Select all</Text>
      </TouchableOpacity>
      {INTEREST_GROUPS.map((group) => (
        <View key={group.label} className="mb-2">
          <Text className="text-xs font-montserrat-semibold text-gray-400 uppercase tracking-wide mb-2">
            {group.label}
          </Text>
          {group.items.map((item) => {
            const isSelected = selectedInterests.includes(item);
            return (
              <TouchableOpacity
                key={item}
                className={`flex-row items-center p-4 rounded-xl border mb-3 ${
                  isSelected
                    ? "border-primary-500 bg-primary-50"
                    : "border-gray-200 bg-gray-50"
                }`}
                onPress={() => toggleItem(setSelectedInterests, item)}
              >
                <View
                  className={`w-6 h-6 rounded border-2 mr-3 justify-center items-center ${
                    isSelected
                      ? "bg-primary-500 border-primary-500"
                      : "border-gray-300"
                  }`}
                >
                  {isSelected && (
                    <Ionicons name="checkmark" size={16} color="#fff" />
                  )}
                </View>
                <Text className="text-base font-montserrat-medium text-gray-800">
                  {item}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );

  const renderFoodPrefs = () => (
    <View className="flex-1 px-5">
      <Text className="text-sm font-montserrat text-gray-500 mb-6">
        Do you have any dietary preferences or restrictions?{" "}
        <Text className="text-red-500">*</Text>
      </Text>
      {DIET_OPTIONS.map((option) => {
        const isSelected = selectedPrefs.includes(option.key);
        // "No Restrictions" turns the others off; Vegan, Vegetarian and
        // Pescatarian rule each other out.
        const disabled = isDietDisabled(option.key, selectedPrefs);
        return (
          <TouchableOpacity
            key={option.key}
            className={`flex-row items-center p-4 rounded-xl border mb-3 ${
              isSelected
                ? "border-primary-500 bg-primary-50"
                : "border-gray-200 bg-gray-50"
            } ${disabled ? "opacity-40" : ""}`}
            disabled={disabled}
            accessibilityState={{ disabled, checked: isSelected }}
            onPress={() => setSelectedPrefs((prev) => toggleDiet(prev, option.key))}
          >
            <View
              className={`w-6 h-6 rounded border-2 mr-3 justify-center items-center ${
                isSelected
                  ? "bg-primary-500 border-primary-500"
                  : "border-gray-300"
              }`}
            >
              {isSelected && (
                <Ionicons name="checkmark" size={16} color="#fff" />
              )}
            </View>
            <Text className="text-base font-montserrat-medium text-gray-800">
              {option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderFoodAllergens = () => (
    <View className="flex-1 px-5">
      <Text className="text-sm font-montserrat text-gray-500 mb-6">
        Do you have any food allergens? Select all that apply.
      </Text>
      {Allergens.map((item) => {
        const isSelected = selectedAllergens.includes(item);
        return (
          <TouchableOpacity
            key={item}
            className={`flex-row items-center p-4 rounded-xl border mb-3 ${
              isSelected
                ? "border-primary-500 bg-primary-50"
                : "border-gray-200 bg-gray-50"
            }`}
            onPress={() => handleAllergenPress(item)}
          >
            <View
              className={`w-6 h-6 rounded border-2 mr-3 justify-center items-center ${
                isSelected
                  ? "bg-primary-500 border-primary-500"
                  : "border-gray-300"
              }`}
            >
              {isSelected && (
                <Ionicons name="checkmark" size={16} color="#fff" />
              )}
            </View>
            <Text className="text-base font-montserrat-medium text-gray-800">
              {item}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const renderCompleteProfile = () => (
    <View className="flex-1 px-5">
      <Text className="text-sm font-montserrat text-gray-500 mb-6">
        Add a display name and bio so others can get to know you.
      </Text>

      <View className="items-center mb-6">
        <View className="w-24 h-24">
          <TouchableOpacity
            onPress={pickImage}
            disabled={isUploadingImage}
            className="w-24 h-24 rounded-full bg-gray-200 justify-center items-center overflow-hidden"
          >
            {profileImageUri ? (
              <Image
                source={{ uri: profileImageUri }}
                className="w-24 h-24 rounded-full"
              />
            ) : (
              <Ionicons name="camera-outline" size={32} color="#9ca3af" />
            )}
            {isUploadingImage && (
              <View className="absolute inset-0 bg-black/65 justify-center items-center">
                <ActivityIndicator color="#fff" />
              </View>
            )}
          </TouchableOpacity>
          {profileImageUri && !isUploadingImage && (
            <TouchableOpacity
              onPress={handleRotateImage}
              className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-primary-600 justify-center items-center border-2 border-white"
            >
              <Ionicons name="reload-outline" size={16} color="#fff" />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity onPress={pickImage} disabled={isUploadingImage}>
          <Text className="text-sm font-montserrat text-gray-500 mt-2">
            {profileImageUri ? "Change Photo" : "Add Photo"}
          </Text>
        </TouchableOpacity>
      </View>

      <View className="mb-5">
        <Text className="text-sm font-montserrat-semibold text-gray-800 mb-2">
          Bio
        </Text>
        <View className="bg-gray-50 rounded-xl border border-gray-200 px-4 pt-3">
          <TextInput
            className="text-base font-montserrat-medium text-gray-800"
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
  );

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return renderWelcome();
      case 1:
        return renderAboutYou();
      case 2:
        return renderInterests();
      case 3:
        return renderFoodPrefs();
      case 4:
        return renderFoodAllergens();
      case 5:
        return renderCompleteProfile();
      default:
        return null;
    }
  };

  const getButtonLabel = () => {
    if (step === 0) return "Continue";
    if (step === TOTAL_STEPS - 1) return isLoading ? "Finishing..." : "Finish";
    return "Next";
  };

  const currentProgressStep = Math.max(step, 1);
  return (
    <SafeAreaView className="flex-1 bg-white">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        {/* FIXED HEADER - hidden on welcome step */}
        {step > 0 && (
          <View className="w-full max-w-[480px] self-center">
            <View className="px-5 pb-3">
              <TouchableOpacity
                className="self-start flex-row items-center"
                onPress={handlePrevious}
              >
                <Ionicons name="chevron-back" size={18} color="#f59e0b" />
                <Text className="text-base font-montserrat-medium text-amber-500">
                  Previous
                </Text>
              </TouchableOpacity>
            </View>

            {/* Title */}
            <View className="mb-3 mt-2 px-5">
              <Text className="mb-2 text-xs font-montserrat-semiboldsemibold uppercase tracking-[2px] text-primary-700">
                Profile Setup
              </Text>
              <Text className="text-2xl font-montserrat-bold text-gray-800">
                {STEP_TITLES[step]}
              </Text>
              <Text className="mt-2 text-sm font-montserrat text-gray-500">
                Step {step} of {ACTIONABLE_STEPS}
              </Text>
            </View>

            {/* Progress */}
            <View className="mb-4 mt-2 px-5">
              <View className="mb-2 h-2 overflow-hidden rounded-full bg-gray-200">
                <View
                  className="h-full rounded-full bg-amber-500"
                  style={{
                    width: `${(currentProgressStep / ACTIONABLE_STEPS) * 100}%`,
                  }}
                />
              </View>
            </View>
          </View>
        )}

        {/* SCROLLABLE CONTENT */}
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-1 w-full max-w-[480px] self-center">
            {renderStepContent()}
          </View>
        </ScrollView>

        {/* FIXED FOOTER */}
        <View className="px-5 pb-6 pt-3 w-full max-w-[480px] self-center">
          <TouchableOpacity
            className={`rounded-xl py-4 items-center ${
              canProceed()
                ? isLoading
                  ? "bg-amber-400 opacity-60"
                  : "bg-amber-500"
                : "bg-gray-300"
            }`}
            onPress={handleNext}
            disabled={!canProceed() || isLoading}
          >
            <Text className="text-white font-montserrat-bold text-xl font-semibold">
              {getButtonLabel()}
            </Text>
          </TouchableOpacity>

          {step === 0 && (
            <Text className="mt-10 font-montserrat-medium text-center text-gray-400">
              Your information is secure with us and will only be used to help
              you find best matches
            </Text>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default AccountSetupScreen;
