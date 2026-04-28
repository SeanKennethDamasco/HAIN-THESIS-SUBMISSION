import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuthStore } from "../../store/authStore";

const CONFETTI_COLORS = ["#F59E0B", "#E8763A", "#194132", "#FACC15", "#2C5B49"];
const CONFETTI_PIECES: Array<{
  left: `${number}%`;
  delay: number;
  duration: number;
  rotate: string;
  size: number;
}> = [
  { left: "8%", delay: 0, duration: 3400, rotate: "-18deg", size: 12 },
  { left: "22%", delay: 500, duration: 3000, rotate: "16deg", size: 14 },
  { left: "36%", delay: 200, duration: 3600, rotate: "-12deg", size: 10 },
  { left: "52%", delay: 900, duration: 3200, rotate: "20deg", size: 12 },
  { left: "66%", delay: 300, duration: 3500, rotate: "-16deg", size: 13 },
  { left: "80%", delay: 700, duration: 3100, rotate: "14deg", size: 11 },
  { left: "90%", delay: 100, duration: 3300, rotate: "-20deg", size: 9 },
];

type ConfettiPieceProps = {
  color: string;
  delay: number;
  duration: number;
  left: `${number}%`;
  rotate: string;
  size: number;
};

function ConfettiPiece({ color, delay, duration, left, rotate, size }: ConfettiPieceProps) {
  const translateY = useRef(new Animated.Value(-140)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animate = () => {
      translateY.setValue(-140);
      opacity.setValue(0);

      Animated.sequence([
        Animated.delay(delay),
        Animated.parallel([
          Animated.timing(opacity, {
            toValue: 1,
            duration: 260,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: 760,
            duration,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
        ]),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 260,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start(() => animate());
    };

    animate();
  }, [delay, duration, opacity, translateY]);

  return (
    <Animated.View
      style={{
        position: "absolute",
        left,
        top: -40,
        opacity,
        transform: [{ translateY }, { rotate }],
      }}
    >
      <View
        style={{
          width: size,
          height: size * 2.2,
          borderRadius: 999,
          backgroundColor: color,
        }}
      />
    </Animated.View>
  );
}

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
  }, [badgeOpacity, badgeScale, cardOpacity, cardTranslateY, glowScale, titleOpacity, titleTranslateY]);

  const displayName =
    user?.display_name || user?.username || user?.email?.split("@")[0] || "Chef";

  const confetti = useMemo(
    () =>
      CONFETTI_PIECES.map((piece, index) => ({
        ...piece,
        color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
      })),
    [],
  );

  return (
    <SafeAreaView className="flex-1 bg-[#F6F0E1]">
      <View className="flex-1 overflow-hidden">
        {confetti.map((piece, index) => (
          <ConfettiPiece
            key={`${piece.left}-${index}`}
            color={piece.color}
            delay={piece.delay}
            duration={piece.duration}
            left={piece.left}
            rotate={piece.rotate}
            size={piece.size}
          />
        ))}

        <View className="flex-1 px-6 py-8 justify-center">
          <Animated.View
            style={{
              opacity: cardOpacity,
              transform: [{ translateY: cardTranslateY }],
            }}
            className="rounded-[32px] border border-[#E7D9B6] bg-[#FFF9EC] px-6 py-8 shadow-sm"
          >
            <View className="items-center">
              <Animated.View
                style={{
                  position: "absolute",
                  top: -6,
                  width: 176,
                  height: 176,
                  borderRadius: 999,
                  backgroundColor: "#FDE7B0",
                  transform: [{ scale: glowScale }],
                }}
              />

              <Animated.View
                style={{
                  opacity: badgeOpacity,
                  transform: [{ scale: badgeScale }],
                }}
                className="mt-2 h-28 w-28 items-center justify-center rounded-full border-[6px] border-[#FFF4D6] bg-[#194132]"
              >
                <Ionicons name="checkmark" size={50} color="#FFF9EC" />
              </Animated.View>

              <Animated.View
                style={{
                  opacity: titleOpacity,
                  transform: [{ translateY: titleTranslateY }],
                }}
                className="items-center mt-8"
              >
                <View className="rounded-full bg-[#FDECC8] px-4 py-2">
                  <Text className="text-[11px] font-bold uppercase tracking-[2px] text-[#B6642F]">
                    Setup Complete
                  </Text>
                </View>

                <Text className="mt-5 text-center text-4xl font-bold leading-tight text-[#183C30]">
                  Welcome to HAIN
                </Text>

                <Text className="mt-3 text-center text-xl font-semibold text-[#2C5B49]">
                  {displayName}
                </Text>

                <Text className="mt-5 text-center text-base leading-7 text-[#5A625A]">
                  Your profile is ready. Recipes, meal plans, and recommendations
                  can now adjust to your preferences.
                </Text>

                <View className="mt-8 w-full rounded-3xl bg-[#F8F1DD] px-4 py-4">
                  <View className="flex-row items-center">
                    <View className="h-10 w-10 items-center justify-center rounded-full bg-[#E7F1EC]">
                      <Ionicons name="sparkles-outline" size={20} color="#194132" />
                    </View>
                    <View className="ml-3 flex-1">
                      <Text className="text-sm font-semibold text-[#194132]">
                        Personalized experience unlocked
                      </Text>
                      <Text className="mt-1 text-sm leading-5 text-[#65706A]">
                        Your feed and suggestions will now start using your setup.
                      </Text>
                    </View>
                  </View>
                </View>
              </Animated.View>
            </View>

            <TouchableOpacity
              className="mt-8 rounded-2xl bg-amber-500 py-4 items-center"
              onPress={clearOnboardingSuccess}
              activeOpacity={0.9}
            >
              <Text className="text-lg font-semibold text-white">Start Cooking</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </View>
    </SafeAreaView>
  );
}
