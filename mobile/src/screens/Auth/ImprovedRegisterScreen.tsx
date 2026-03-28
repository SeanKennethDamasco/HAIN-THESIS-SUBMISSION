import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";

const ImprovedRegisterScreen = () => {
  const navigation = useNavigation();
  const { register, isLoading } = useAuthStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  const handleRegister = async () => {
    if (!email || !password || !confirmPassword) {
      Alert.alert("Error", "Please fill in all fields");
      return;
    }

    if (!agreedToTerms) {
      Alert.alert("Error", "Please agree to the Terms & Conditions and Privacy Policy");
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert("Error", "Passwords do not match");
      return;
    }

    if (password.length < 8) {
      Alert.alert("Error", "Password must be at least 8 characters");
      return;
    }

    try {
      await register({ fullName: email.split("@")[0], name: email.split("@")[0], email, password });
    } catch (error: any) {
      Alert.alert(
        "Registration Failed",
        error.response?.data?.error || error.message || "Please try again",
      );
    }
  };

  const handleGoogleSignUp = () => {
    Alert.alert("Coming Soon", "Google sign-up will be available soon!");
  };

  const handleFacebookSignUp = () => {
    Alert.alert("Coming Soon", "Facebook sign-up will be available soon!");
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      className="flex-1 bg-primary-800"
    >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Green Header */}
        <View className="pt-16 pb-8 px-6 items-center">
          <Text className="text-5xl font-bold text-white tracking-widest mb-2">
            HAIN
          </Text>
          <Text className="text-sm text-primary-100 italic">
            &quot;Time to create something delicious&quot;
          </Text>
        </View>

        {/* White Card Container */}
        <View className="flex-1 bg-white rounded-t-[32px] pt-8 px-6">
          <View className="flex-1">
            <Text className="text-3xl font-bold text-gray-800 mb-2">
              Create Account
            </Text>
            <Text className="text-sm text-gray-500 mb-6">
              Fill your information on register{"\n"}with your social account
            </Text>

            {/* Email Input */}
            <View className="mb-4">
              <Text className="text-sm font-semibold text-gray-800 mb-2">
                Email
              </Text>
              <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
                <Ionicons
                  name="mail-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 h-14 text-base text-gray-800"
                  placeholder="Enter your email"
                  placeholderTextColor="#9ca3af"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  editable={!isLoading}
                />
              </View>
            </View>

            {/* Password Input */}
            <View className="mb-4">
              <Text className="text-sm font-semibold text-gray-800 mb-2">
                Password
              </Text>
              <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
                <Ionicons
                  name="lock-closed-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 h-14 text-base text-gray-800"
                  placeholder="Enter your password"
                  placeholderTextColor="#9ca3af"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  editable={!isLoading}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  className="p-1"
                >
                  <Ionicons
                    name={showPassword ? "eye-outline" : "eye-off-outline"}
                    size={20}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Confirm Password Input */}
            <View className="mb-4">
              <Text className="text-sm font-semibold text-gray-800 mb-2">
                Confirm Password
              </Text>
              <View className="flex-row items-center bg-gray-50 rounded-xl border border-gray-200 px-4">
                <Ionicons
                  name="lock-closed-outline"
                  size={20}
                  color="#9ca3af"
                  style={{ marginRight: 12 }}
                />
                <TextInput
                  className="flex-1 h-14 text-base text-gray-800"
                  placeholder="Confirm your password"
                  placeholderTextColor="#9ca3af"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry={!showConfirmPassword}
                  editable={!isLoading}
                />
                <TouchableOpacity
                  onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="p-1"
                >
                  <Ionicons
                    name={
                      showConfirmPassword ? "eye-outline" : "eye-off-outline"
                    }
                    size={20}
                    color="#9ca3af"
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Terms & Conditions Checkbox */}
            <TouchableOpacity
              className="flex-row items-center mb-4 mt-2"
              onPress={() => setAgreedToTerms(!agreedToTerms)}
              activeOpacity={0.7}
            >
              <View
                className={`w-6 h-6 rounded-md border-2 mr-3 items-center justify-center ${
                  agreedToTerms
                    ? "bg-green-500 border-green-500"
                    : "border-gray-300 bg-white"
                }`}
              >
                {agreedToTerms && (
                  <Ionicons name="checkmark" size={16} color="#fff" />
                )}
              </View>
              <Text className="text-sm text-gray-600 flex-1 flex-wrap">
                I agree with{" "}
                <Text className="text-secondary-500 font-semibold">
                  Terms & Conditions
                </Text>{" "}
                and{" "}
                <Text className="text-secondary-500 font-semibold">
                  Privacy Policy
                </Text>
                .
              </Text>
            </TouchableOpacity>

            {/* Sign Up Button */}
            <TouchableOpacity
              className={`bg-amber-500 rounded-xl py-4 items-center mt-2 mb-6 ${
                isLoading ? "opacity-60" : ""
              }`}
              onPress={handleRegister}
              disabled={isLoading}
            >
              <Text className="text-white text-base font-semibold">
                {isLoading ? "Creating account..." : "Sign Up"}
              </Text>
            </TouchableOpacity>

            {/* Divider */}
            <View className="flex-row items-center mb-6">
              <View className="flex-1 h-px bg-gray-200" />
              <Text className="px-4 text-sm text-gray-400">
                Or sign in with
              </Text>
              <View className="flex-1 h-px bg-gray-200" />
            </View>

            {/* Social Sign Up Buttons */}
            <View className="flex-row justify-center gap-4 mb-6">
              <TouchableOpacity
                className="w-14 h-14 rounded-full bg-white border border-gray-200 justify-center items-center shadow-sm"
                onPress={handleGoogleSignUp}
              >
                <Ionicons name="logo-google" size={24} color="#DB4437" />
              </TouchableOpacity>

              <TouchableOpacity
                className="w-14 h-14 rounded-full bg-white border border-gray-200 justify-center items-center shadow-sm"
                onPress={handleFacebookSignUp}
              >
                <Ionicons name="logo-facebook" size={24} color="#4267B2" />
              </TouchableOpacity>
            </View>

            {/* Sign In Link */}
            <View className="flex-row justify-center pb-8">
              <Text className="text-sm text-gray-800">
                Already have an account?{" "}
              </Text>
              <TouchableOpacity
                onPress={() => navigation.navigate("Login" as never)}
              >
                <Text className="text-sm text-secondary-500 font-semibold">
                  Sign in
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default ImprovedRegisterScreen;
