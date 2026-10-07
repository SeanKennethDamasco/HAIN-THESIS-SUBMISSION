import React, { useMemo, useState } from "react";
import {
  Modal,
  Platform,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { useAuthStore } from "../../store/authStore";
import {
  containsEmoji,
  isSafeStrictText,
  sanitizeMultiSpaceText,
  sanitizeText,
} from "../../utils/validation";
import { setProfileCompletionBypass } from "../../utils/profileCompletionBypass";
import { hainAlert } from "../../components/hainAlert";

import SheetModal from "../../components/SheetModal";
const TOTAL_STEPS = 8;

const INTEREST_OPTIONS = [
  "Quick meals",
  "Budget-friendly meals",
  "Healthy meals",
  "Filipino dishes",
  "Meal planning",
  "Pantry-based cooking",
  "Leftover recipes",
  "Beginner-friendly recipes",
  "Family meals",
  "Snacks",
] as const;

const DIETARY_OPTIONS = [
  "No specific diet",
  "Vegetarian",
  "Vegan",
  "Pescatarian",
  "Low-carb",
  "High-protein",
  "Low-sodium",
  "Low-fat",
  "Diabetic-friendly",
  "Halal-friendly",
] as const;

const ALLERGEN_OPTIONS = [
  "None",
  "Peanuts",
  "Tree nuts",
  "Dairy",
  "Egg",
  "Seafood",
  "Shellfish",
  "Soy",
  "Wheat / Gluten",
  "Sesame",
] as const;

const FOOD_PREFERENCE_OPTIONS = [
  "No preference",
  "Chicken",
  "Pork",
  "Beef",
  "Fish",
  "Vegetables",
  "Rice meals",
  "Soup dishes",
  "Noodles / Pasta",
  "Spicy food",
  "Sweet food",
  "Filipino cuisine",
  "Regional Filipino dishes",
] as const;

const SKILL_LEVEL_OPTIONS = ["Beginner", "Intermediate", "Advanced"] as const;
const MEAL_GOAL_OPTIONS = [
  "Breakfast",
  "Lunch",
  "Dinner",
  "Snack",
  "All Day",
] as const;
const COOKING_TIME_OPTIONS = [
  "Under 15 mins",
  "15-30 mins",
  "30-60 mins",
  "Any",
] as const;
const KITCHEN_TOOL_OPTIONS = [
  "Stove",
  "Rice cooker",
  "Microwave",
  "Oven",
  "Air fryer",
  "Blender",
] as const;
const GENDER_OPTIONS = ["Male", "Female"] as const;

const STEP_META = [
  {
    title: "Welcome",
    short: "Start",
    subtitle: "A cleaner setup before you enter the app.",
  },
  {
    title: "Profile Details",
    short: "Profile",
    subtitle: "Basic identity details for your account.",
  },
  {
    title: "Interests",
    short: "Interests",
    subtitle: "Choose topics and recipe styles you care about.",
  },
  {
    title: "Dietary Preferences",
    short: "Diet",
    subtitle: "Tell us if you follow a specific food pattern.",
  },
  {
    title: "Allergens",
    short: "Allergens",
    subtitle: "Avoid ingredients that can trigger allergies.",
  },
  {
    title: "Food Preferences",
    short: "Food",
    subtitle: "Pick the foods and cuisines you usually enjoy.",
  },
  {
    title: "Cooking Profile",
    short: "Cooking",
    subtitle: "Share your kitchen setup and time expectations.",
  },
  {
    title: "Review & Finish",
    short: "Review",
    subtitle: "Inspect everything before entering the app.",
  },
] as const;

function toggleExclusiveSelection(
  current: string[],
  item: string,
  exclusiveLabel: string,
) {
  if (item === exclusiveLabel) {
    return current.includes(exclusiveLabel) ? [] : [exclusiveLabel];
  }

  const withoutExclusive = current.filter((value) => value !== exclusiveLabel);
  return current.includes(item)
    ? withoutExclusive.filter((value) => value !== item)
    : [...withoutExclusive, item];
}

function formatDateForDisplay(date: Date) {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
}

function SectionIntro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <View className="mb-6">
      <Text className="mb-2 text-xs font-bold uppercase tracking-[2px] text-amber-600">
        {eyebrow}
      </Text>
      <Text className="mb-3 text-3xl font-bold leading-tight text-gray-900">
        {title}
      </Text>
      <Text className="text-base leading-7 text-gray-500">{description}</Text>
    </View>
  );
}

function ProgressHeader({
  step,
  onPrevious,
}: {
  step: number;
  onPrevious: () => void;
}) {
  const active = STEP_META[step];
  const progressPercent = Math.round((step / (TOTAL_STEPS - 1)) * 100);

  return (
    <LinearGradient
      colors={["#123524", "#21573e", "#e7a83f"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      className="rounded-b-[24px] px-5 pb-4 pt-3"
    >
      <View className="mb-3 flex-row items-start justify-between">
        <View className="flex-1">
          <View className="mb-2 flex-row items-center">
            {step > 0 ? (
              <TouchableOpacity
                onPress={onPrevious}
                className="mr-2 h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/10"
              >
                <Ionicons name="arrow-back" size={18} color="#ffffff" />
              </TouchableOpacity>
            ) : null}

            <View className="h-9 flex-row items-center rounded-full bg-white/15 px-3">
              <Text className="text-[11px] font-semibold uppercase tracking-[1.5px] text-white/80">
                Step {step + 1} of {TOTAL_STEPS}
              </Text>
            </View>
          </View>
          <Text className="mb-1 text-[30px] font-bold leading-tight text-white">
            {active.title}
          </Text>
          <Text className="text-[13px] leading-5 text-white/80">{active.subtitle}</Text>
        </View>
      </View>

      <View className="mb-3 h-2 overflow-hidden rounded-full bg-white/15">
        <View
          className="h-full rounded-full bg-[#fff2c7]"
          style={{ width: `${Math.max(progressPercent, 12)}%` }}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingRight: 8 }}
      >
        {STEP_META.map((item, index) => {
          const isActive = index === step;
          const isDone = index < step;
          return (
            <View
              key={item.title}
              className={`mr-2 min-w-[88px] rounded-2xl px-3 py-2 ${
                isActive
                  ? "bg-white"
                  : isDone
                    ? "bg-white/15"
                    : "border border-white/10 bg-black/10"
              }`}
            >
              <Text
                className={`mb-1 text-[10px] font-bold uppercase tracking-[1px] ${
                  isActive ? "text-amber-700" : "text-white/60"
                }`}
              >
                {String(index + 1).padStart(2, "0")}
              </Text>
              <Text
                className={`text-xs font-semibold ${
                  isActive ? "text-gray-900" : "text-white"
                }`}
              >
                {item.short}
              </Text>
            </View>
          );
        })}
      </ScrollView>
    </LinearGradient>
  );
}

function OptionCard({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      className={`mb-3 flex-row items-center rounded-2xl border px-4 py-4 ${
        selected
          ? "border-primary-600 bg-primary-50"
          : "border-gray-200 bg-white"
      }`}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View
        className={`mr-4 h-6 w-6 items-center justify-center rounded-full border-2 ${
          selected
            ? "border-primary-600 bg-primary-600"
            : "border-gray-300 bg-white"
        }`}
      >
        {selected ? <Ionicons name="checkmark" size={14} color="#ffffff" /> : null}
      </View>
      <Text
        className={`flex-1 text-base font-medium ${
          selected ? "text-primary-800" : "text-gray-800"
        }`}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function ChoicePill({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      className={`mr-3 mb-3 rounded-full border px-4 py-3 ${
        selected
          ? "border-primary-600 bg-primary-50"
          : "border-gray-200 bg-gray-50"
      }`}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <Text
        className={`text-sm font-semibold ${
          selected ? "text-primary-700" : "text-gray-700"
        }`}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function InputCard({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <View className="mb-5 rounded-3xl border border-gray-200 bg-white p-4">
      <Text className="mb-3 text-sm font-semibold uppercase tracking-[1px] text-gray-500">
        {label}
      </Text>
      {children}
    </View>
  );
}

function ReviewCard({
  title,
  value,
  onEdit,
}: {
  title: string;
  value: string;
  onEdit: () => void;
}) {
  return (
    <View className="mb-4 rounded-3xl border border-gray-200 bg-white p-5">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-lg font-semibold text-gray-900">{title}</Text>
        <TouchableOpacity
          className="rounded-full bg-amber-50 px-4 py-2"
          onPress={onEdit}
        >
          <Text className="text-sm font-semibold text-amber-700">Edit</Text>
        </TouchableOpacity>
      </View>
      <Text className="text-sm leading-7 text-gray-600">{value}</Text>
    </View>
  );
}

export default function PrototypeAccountSetupScreen() {
  const user = useAuthStore((state) => state.user);
  const [step, setStep] = useState(0);
  const [displayName, setDisplayName] = useState("");
  const [birthdate, setBirthdate] = useState("");
  const [birthdateObj, setBirthdateObj] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [gender, setGender] = useState("");
  const [bio, setBio] = useState("");
  const [profileImageUri, setProfileImageUri] = useState<string | null>(null);
  const [interests, setInterests] = useState<string[]>([]);
  const [dietaryPreferences, setDietaryPreferences] = useState<string[]>([]);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [foodPreferences, setFoodPreferences] = useState<string[]>([]);
  const [cookingSkillLevel, setCookingSkillLevel] = useState("");
  const [usualMealGoal, setUsualMealGoal] = useState("");
  const [cookingTimePreference, setCookingTimePreference] = useState("");
  const [kitchenTools, setKitchenTools] = useState<string[]>([]);
  const [isEnteringApp, setIsEnteringApp] = useState(false);

  const sanitizedDisplayName = useMemo(
    () => sanitizeMultiSpaceText(displayName),
    [displayName],
  );

  const canProceed = () => {
    switch (step) {
      case 0:
        return true;
      case 1:
        return Boolean(sanitizedDisplayName) && Boolean(birthdate) && Boolean(gender);
      case 2:
        return interests.length > 0;
      case 3:
        return dietaryPreferences.length > 0;
      case 4:
        return allergens.length > 0;
      case 5:
        return foodPreferences.length > 0;
      case 6:
        return Boolean(cookingSkillLevel) && Boolean(cookingTimePreference);
      case 7:
        return true;
      default:
        return false;
    }
  };

  const openImagePicker = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== "granted") {
      hainAlert(
        "Permission required",
        "Please allow access to your photo library to select a profile photo.",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled) {
      setProfileImageUri(result.assets[0].uri);
    }
  };

  const handleNext = () => {
    if (step === 1) {
      if (
        sanitizedDisplayName &&
        (containsEmoji(sanitizedDisplayName) || !isSafeStrictText(sanitizedDisplayName))
      ) {
        hainAlert(
          "Invalid Display Name",
          "Display name contains unsupported characters.",
        );
        return;
      }
    }

    if (step < TOTAL_STEPS - 1) {
      setStep((current) => current + 1);
    }
  };

  const handleContinueToApp = async () => {
    try {
      setIsEnteringApp(true);
      await setProfileCompletionBypass(user?.user_id);
      useAuthStore.setState({ profileCompleted: true });
    } catch {
      hainAlert("Error", "Could not continue to the app. Please try again.");
    } finally {
      setIsEnteringApp(false);
    }
  };

  const renderWelcome = () => (
    <View className="rounded-[32px] bg-white p-6">
      <SectionIntro
        eyebrow="Fresh Setup"
        title="A better first-run experience for HAIN."
        description="This prototype focuses on a cleaner onboarding flow with stronger hierarchy, easier scanning, and more deliberate step-by-step choices."
      />

      <View className="mb-4 rounded-3xl border border-gray-200 bg-[#f6f4ec] p-5">
        <Text className="mb-2 text-lg font-semibold text-gray-900">
          What you will configure
        </Text>
        <Text className="text-sm leading-7 text-gray-600">
          Profile details, interests, diet, allergens, food preferences, cooking
          setup, and a final review before you enter the app.
        </Text>
      </View>

      <View className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
        <Text className="mb-2 text-lg font-semibold text-amber-900">
          Testing mode
        </Text>
        <Text className="text-sm leading-7 text-amber-800">
          Finish does not save the new onboarding data yet. It only drops a local
          bypass so you can move into the app and keep iterating on the UX.
        </Text>
      </View>
    </View>
  );

  const renderProfileDetails = () => (
    <View className="rounded-[32px] bg-[#f8f7f2] p-5">
      <SectionIntro
        eyebrow="Step 1"
        title="Set up your basic profile."
        description="Start with the essentials. The required fields are grouped in cards so they are faster to complete on mobile."
      />

      <InputCard label="Profile Photo">
        <TouchableOpacity className="items-center" onPress={openImagePicker}>
          <View className="mb-3 h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-[#e9e6dc]">
            {profileImageUri ? (
              <Image
                source={{ uri: profileImageUri }}
                className="h-28 w-28 rounded-full"
              />
            ) : (
              <Ionicons name="camera-outline" size={34} color="#7a7468" />
            )}
          </View>
          <Text className="text-sm font-medium text-gray-600">
            {profileImageUri ? "Change photo" : "Add photo (optional)"}
          </Text>
        </TouchableOpacity>
      </InputCard>

      <InputCard label="Display Name">
        <View className="flex-row items-center rounded-2xl bg-gray-50 px-4">
          <Ionicons
            name="person-outline"
            size={20}
            color="#9ca3af"
            style={{ marginRight: 12 }}
          />
          <TextInput
            className="h-14 flex-1 text-base text-gray-800"
            placeholder="Enter a display name"
            placeholderTextColor="#9ca3af"
            value={displayName}
            onChangeText={setDisplayName}
          />
        </View>
      </InputCard>

      <InputCard label="Birthdate">
        <TouchableOpacity
          className="h-14 flex-row items-center rounded-2xl bg-gray-50 px-4"
          onPress={() => setShowDatePicker(true)}
          activeOpacity={0.85}
        >
          <Ionicons
            name="calendar-outline"
            size={20}
            color="#9ca3af"
            style={{ marginRight: 12 }}
          />
          <Text
            className={`flex-1 text-base ${
              birthdate ? "text-gray-800" : "text-gray-400"
            }`}
          >
            {birthdate || "MM/DD/YYYY"}
          </Text>
        </TouchableOpacity>
      </InputCard>

      <InputCard label="Gender">
        <View className="flex-row gap-3">
          {GENDER_OPTIONS.map((option) => (
            <ChoicePill
              key={option}
              label={option}
              selected={gender === option}
              onPress={() => setGender(option)}
            />
          ))}
        </View>
      </InputCard>

      <InputCard label="Bio">
        <View className="rounded-2xl bg-gray-50 px-4 pt-3">
          <TextInput
            className="text-base text-gray-800"
            placeholder="Tell us about yourself (optional)"
            placeholderTextColor="#9ca3af"
            value={bio}
            onChangeText={setBio}
            multiline
            numberOfLines={4}
            style={{ minHeight: 110, textAlignVertical: "top" }}
          />
        </View>
      </InputCard>
    </View>
  );

  const renderMultiSelectStep = (
    eyebrow: string,
    title: string,
    description: string,
    options: readonly string[],
    selected: string[],
    setSelected: React.Dispatch<React.SetStateAction<string[]>>,
    exclusiveLabel?: string,
  ) => (
    <View className="rounded-[32px] bg-[#f8f7f2] p-5">
      <SectionIntro
        eyebrow={eyebrow}
        title={title}
        description={description}
      />

      <View className="rounded-3xl border border-gray-200 bg-white p-4">
        {options.map((option) => (
          <OptionCard
            key={option}
            label={option}
            selected={selected.includes(option)}
            onPress={() =>
              setSelected((current) =>
                exclusiveLabel
                  ? toggleExclusiveSelection(current, option, exclusiveLabel)
                  : current.includes(option)
                    ? current.filter((value) => value !== option)
                    : [...current, option],
              )
            }
          />
        ))}
      </View>
    </View>
  );

  const renderCookingProfile = () => (
    <View className="rounded-[32px] bg-[#f8f7f2] p-5">
      <SectionIntro
        eyebrow="Step 6"
        title="Tell us about your cooking setup."
        description="This step is more useful when grouped into smaller cards than one long list, so each decision stays easy to scan."
      />

      <InputCard label="Cooking Skill Level">
        <View className="flex-row flex-wrap">
          {SKILL_LEVEL_OPTIONS.map((option) => (
            <ChoicePill
              key={option}
              label={option}
              selected={cookingSkillLevel === option}
              onPress={() => setCookingSkillLevel(option)}
            />
          ))}
        </View>
      </InputCard>

      <InputCard label="Usual Meal Goal">
        <View className="flex-row flex-wrap">
          {MEAL_GOAL_OPTIONS.map((option) => (
            <ChoicePill
              key={option}
              label={option}
              selected={usualMealGoal === option}
              onPress={() => setUsualMealGoal(option)}
            />
          ))}
        </View>
      </InputCard>

      <InputCard label="Cooking Time Preference">
        <View className="flex-row flex-wrap">
          {COOKING_TIME_OPTIONS.map((option) => (
            <ChoicePill
              key={option}
              label={option}
              selected={cookingTimePreference === option}
              onPress={() => setCookingTimePreference(option)}
            />
          ))}
        </View>
      </InputCard>

      <InputCard label="Kitchen Tools">
        <View className="flex-row flex-wrap">
          {KITCHEN_TOOL_OPTIONS.map((option) => (
            <ChoicePill
              key={option}
              label={option}
              selected={kitchenTools.includes(option)}
              onPress={() =>
                setKitchenTools((current) =>
                  current.includes(option)
                    ? current.filter((value) => value !== option)
                    : [...current, option],
                )
              }
            />
          ))}
        </View>
      </InputCard>
    </View>
  );

  const renderReview = () => (
    <View className="rounded-[32px] bg-[#f8f7f2] p-5">
      <SectionIntro
        eyebrow="Step 7"
        title="Review the full setup before finishing."
        description="Every section is shown as a separate card so you can jump back quickly during testing without hunting for the right step."
      />

      <ReviewCard
        title="Profile Details"
        value={[
          `Display name: ${sanitizedDisplayName || "Not set"}`,
          `Birthdate: ${birthdate || "Not set"}`,
          `Gender: ${gender || "Not set"}`,
          `Bio: ${sanitizeText(bio) || "Not provided"}`,
          `Profile photo: ${profileImageUri ? "Added" : "Not added"}`,
        ].join("\n")}
        onEdit={() => setStep(1)}
      />
      <ReviewCard
        title="Interests"
        value={interests.join(", ")}
        onEdit={() => setStep(2)}
      />
      <ReviewCard
        title="Dietary Preferences"
        value={dietaryPreferences.join(", ")}
        onEdit={() => setStep(3)}
      />
      <ReviewCard
        title="Allergens"
        value={allergens.join(", ")}
        onEdit={() => setStep(4)}
      />
      <ReviewCard
        title="Food Preferences"
        value={foodPreferences.join(", ")}
        onEdit={() => setStep(5)}
      />
      <ReviewCard
        title="Cooking Profile"
        value={[
          `Skill level: ${cookingSkillLevel || "Not set"}`,
          `Meal goal: ${usualMealGoal || "Not set"}`,
          `Cooking time: ${cookingTimePreference || "Not set"}`,
          `Kitchen tools: ${
            kitchenTools.length > 0 ? kitchenTools.join(", ") : "None selected"
          }`,
        ].join("\n")}
        onEdit={() => setStep(6)}
      />

      <View className="rounded-3xl border border-dashed border-amber-300 bg-amber-50 p-5">
        <Text className="text-sm leading-7 text-amber-800">
          Continue to App only drops a local testing flag. This lets you validate
          the UX first without committing the new onboarding data to the backend.
        </Text>
      </View>
    </View>
  );

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return renderWelcome();
      case 1:
        return renderProfileDetails();
      case 2:
        return renderMultiSelectStep(
          "Step 2",
          "What are you interested in?",
          "Choose at least one. The list layout keeps long labels readable and selection intent clearer than compact chips.",
          INTEREST_OPTIONS,
          interests,
          setInterests,
        );
      case 3:
        return renderMultiSelectStep(
          "Step 3",
          "Do you follow any dietary preference?",
          "Pick one or more. Selecting 'No specific diet' clears the rest automatically.",
          DIETARY_OPTIONS,
          dietaryPreferences,
          setDietaryPreferences,
          "No specific diet",
        );
      case 4:
        return renderMultiSelectStep(
          "Step 4",
          "Do you have any food allergies?",
          "Choose 'None' or select the allergens we should keep away from your recommendations.",
          ALLERGEN_OPTIONS,
          allergens,
          setAllergens,
          "None",
        );
      case 5:
        return renderMultiSelectStep(
          "Step 5",
          "What food or cuisine do you usually prefer?",
          "Pick the foods and cuisine styles that match your regular eating habits.",
          FOOD_PREFERENCE_OPTIONS,
          foodPreferences,
          setFoodPreferences,
          "No preference",
        );
      case 6:
        return renderCookingProfile();
      case 7:
        return renderReview();
      default:
        return null;
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#efe9db]">
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        className="flex-1"
      >
        <ProgressHeader
          step={step}
          onPrevious={() => setStep((current) => Math.max(0, current - 1))}
        />

        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 28 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {renderStepContent()}
        </ScrollView>

        <View className="border-t border-black/5 bg-white px-5 pb-6 pt-4">
          {step < TOTAL_STEPS - 1 ? (
            <TouchableOpacity
              className={`items-center rounded-2xl py-4 ${
                canProceed() ? "bg-[#194132]" : "bg-gray-300"
              }`}
              onPress={handleNext}
              disabled={!canProceed()}
            >
              <Text className="text-lg font-semibold text-white">
                {step === 0 ? "Start Setup" : "Next Step"}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              className={`items-center rounded-2xl py-4 ${
                isEnteringApp ? "bg-[#346652]" : "bg-[#194132]"
              }`}
              onPress={handleContinueToApp}
              disabled={isEnteringApp}
            >
              <Text className="text-lg font-semibold text-white">
                {isEnteringApp ? "Opening App..." : "Continue to App"}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {showDatePicker && Platform.OS === "android" ? (
          <DateTimePicker
            value={birthdateObj || new Date(2000, 0, 1)}
            mode="date"
            display="default"
            maximumDate={new Date()}
            onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
              setShowDatePicker(false);
              if (selectedDate) {
                setBirthdateObj(selectedDate);
                setBirthdate(formatDateForDisplay(selectedDate));
              }
            }}
          />
        ) : null}

        {showDatePicker && Platform.OS === "ios" ? (
          <SheetModal transparent animationType="slide">
            <TouchableOpacity
              className="flex-1 bg-black/65"
              activeOpacity={1}
              onPress={() => setShowDatePicker(false)}
            />
            <View className="bg-white pb-10">
              <View className="w-full flex-row justify-end border-b border-gray-200 px-4 pb-1 pt-3">
                <TouchableOpacity
                  onPress={() => setShowDatePicker(false)}
                  className="px-4 py-2"
                >
                  <Text className="text-base font-semibold text-amber-500">Done</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker
                value={birthdateObj || new Date(2000, 0, 1)}
                mode="date"
                display="spinner"
                maximumDate={new Date()}
                style={{ height: 200, width: "100%" }}
                textColor="#000000"
                themeVariant="light"
                onChange={(_event: DateTimePickerEvent, selectedDate?: Date) => {
                  if (selectedDate) {
                    setBirthdateObj(selectedDate);
                    setBirthdate(formatDateForDisplay(selectedDate));
                  }
                }}
              />
            </View>
          </SheetModal>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
