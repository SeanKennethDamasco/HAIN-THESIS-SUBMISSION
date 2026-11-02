import React, { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  TouchableOpacity,
  View,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import {
  useFonts,
  Montserrat_400Regular,
  Montserrat_700Bold,
} from "@expo-google-fonts/montserrat";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";

export default function OnboardingSuccessScreen() {
  const { user, clearOnboardingSuccess } = useAuthStore();
  const badgeScale = useRef(new Animated.Value(0.8)).current;
  const badgeOpacity = useRef(new Animated.Value(0)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;
  const cardTranslateY = useRef(new Animated.Value(34)).current;
  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleTranslateY = useRef(new Animated.Value(20)).current;
  const glowScale = useRef(new Animated.Value(0.94)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(badgeScale, {
        toValue: 1,
        damping: 11,
        stiffness: 140,
        useNativeDriver: true,
      }),
      Animated.timing(badgeOpacity, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(cardOpacity, {
        toValue: 1,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(cardTranslateY, {
        toValue: 0,
        duration: 520,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(titleOpacity, {
        toValue: 1,
        duration: 620,
        delay: 120,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(titleTranslateY, {
        toValue: 0,
        duration: 620,
        delay: 120,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    Animated.loop(
      Animated.sequence([
        Animated.timing(glowScale, {
          toValue: 1.04,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(glowScale, {
          toValue: 0.94,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    ).start();
  }, [
    badgeOpacity,
    badgeScale,
    cardOpacity,
    cardTranslateY,
    glowScale,
    titleOpacity,
    titleTranslateY,
  ]);

  const [fontsLoaded] = useFonts({
    Montserrat_400Regular,
    Montserrat_700Bold,
  });

  if (!fontsLoaded) return null;

  const displayName =
    user?.display_name ||
    user?.username ||
    user?.email?.split("@")[0] ||
    "Chef";

  return (
    <SafeAreaView className="flex-1 bg-[#EEF8F5]">
      <View className="flex-1 overflow-hidden">
        <Image
          source={require("../../../assets/images/confettiWelcome.gif")}
          className=" w-screen h-screen absolute"
          resizeMode="contain"
        />
        <View className="flex-1 px-6 justify-center">
          <Animated.View
            style={{
              opacity: cardOpacity,
              transform: [{ translateY: cardTranslateY }],
            }}
            className="px-4"
          >
            <View className="items-center">
              <Animated.View
                style={{
                  opacity: titleOpacity,
                  transform: [{ translateY: titleTranslateY }],
                }}
                className="items-center"
              >
                {/* Ino, HAIN's own mascot (no AI-generated art — app store policy) */}
                <Image
                  source={require("../../../assets/images/inoRobot.png")}
                  style={{ width: 240, height: 265 }}
                  contentFit="contain"
                  accessibilityLabel="Ino, HAIN's cooking assistant"
                />
                <View className=" flex-row items-center gap-2   px-4 py-2">
                  <Ionicons
                    size={20}
                    color="#231f08"
                    name="checkmark-circle"
                  ></Ionicons>

                  <Text className="text-[11px] font-montserrat-bold  uppercase tracking-[2px] text-[#231f08]">
                    Profile Set up!
                  </Text>
                </View>

                <Text className="mt-5 text-center text-4xl font-montserrat-bold leading-tight text-[#023005cf]">
                  Congrats {displayName}
                </Text>
                <Text className=" text-center text-4xl font-montserrat-bold leading-tight text-[#023005cf]">
                  You&apos;re set to start!
                </Text>

                <Text className="mt-5 text-center font-montserrat text-base leading-7 text-[#231f08]]">
                  Your profile is ready. Recipes, meal plans, and
                  recommendations can now adjust to your preferences.
                </Text>
              </Animated.View>
            </View>

            <TouchableOpacity
              className="mt-10 mb-6 rounded-full bg-[#d15a06] py-4 items-center"
              onPress={clearOnboardingSuccess}
              activeOpacity={0.9}
            >
              <Text className="text-lg font-montserrat text-white">
                Welcome to Hain
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </View>
    </SafeAreaView>
  );
}
