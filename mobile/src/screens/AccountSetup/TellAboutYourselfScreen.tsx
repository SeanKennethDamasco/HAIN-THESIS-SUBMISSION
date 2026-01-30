import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { AccountSetupStackParamList } from "../../navigation/types";
import { useProfileSetupStore } from "../../store/profileSetupStore";

type Nav = NativeStackNavigationProp<
  AccountSetupStackParamList,
  "TellAboutYourself"
>;

const TOTAL_STEPS = 6;
const CURRENT_STEP = 3;

const GENDERS = ["Male", "Female"];

const TellAboutYourselfScreen = () => {
  const navigation = useNavigation<Nav>();
  const setAboutYou = useProfileSetupStore((s) => s.setAboutYou);

  const [birthdate, setBirthdate] = useState("");
  const [address, setAddress] = useState("");
  const [gender, setGender] = useState("");

  const canProceed = birthdate.length > 0 && gender.length > 0;

  const handleNext = () => {
    setAboutYou({ dateOfBirth: birthdate, address, gender });
    navigation.navigate("YourInterests");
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
            <Text className="text-amber-500 text-sm font-medium">
              Previous
            </Text>
          </TouchableOpacity>
        </View>

        {/* Title */}
        <View className="px-5 mt-2 mb-1">
          <Text className="text-base font-bold text-gray-800">
            Tell us about yourself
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
            This helps us personalize your experience.
          </Text>

          {/* Birthdate Input */}
          <View className="mb-5">
            <Text className="text-sm font-semibold text-gray-800 mb-2">
              Birthdate
            </Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
              <Ionicons
                name="calendar-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800"
                placeholder="MM/DD/YYYY"
                placeholderTextColor="#9ca3af"
                value={birthdate}
                onChangeText={setBirthdate}
                keyboardType="numbers-and-punctuation"
              />
            </View>
          </View>

          {/* Address Input */}
          <View className="mb-5">
            <Text className="text-sm font-semibold text-gray-800 mb-2">
              Address
            </Text>
            <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
              <Ionicons
                name="location-outline"
                size={20}
                color="#9ca3af"
                style={{ marginRight: 12 }}
              />
              <TextInput
                className="flex-1 h-14 text-base text-gray-800"
                placeholder="Enter your address"
                placeholderTextColor="#9ca3af"
                value={address}
                onChangeText={setAddress}
              />
            </View>
          </View>

          {/* Gender */}
          <View className="mb-5">
            <Text className="text-sm font-semibold text-gray-800 mb-2">
              Gender
            </Text>
            <View className="flex-row gap-3">
              {GENDERS.map((g) => {
                const isSelected = gender === g;
                return (
                  <TouchableOpacity
                    key={g}
                    className={`flex-1 py-4 rounded-xl border items-center ${
                      isSelected
                        ? "border-primary-500 bg-primary-50"
                        : "border-gray-200 bg-gray-50"
                    }`}
                    onPress={() => setGender(g)}
                  >
                    <Text
                      className={`text-base font-medium ${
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

        {/* Bottom Button */}
        <View className="px-5 pb-10 pt-4">
          <TouchableOpacity
            className={`rounded-xl py-4 items-center ${
              canProceed ? "bg-amber-500" : "bg-gray-300"
            }`}
            onPress={handleNext}
            disabled={!canProceed}
          >
            <Text className="text-white text-base font-semibold">Next</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default TellAboutYourselfScreen;
