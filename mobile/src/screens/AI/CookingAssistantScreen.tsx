import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import YoutubePlayer from "react-native-youtube-iframe";
import { RootStackParamList } from "../../navigation/types";
import ApiClient from "../../api/client";

type RouteProps = RouteProp<RootStackParamList, "CookingAssistant">;

function parseStep(raw: string): { label: string; content: string } {
  const match = raw.match(/^Step\s*(\d+)\s*:\s*(.+)$/is);
  if (match) return { label: `Step ${match[1]}`, content: match[2].trim() };
  return { label: "", content: raw.trim() };
}

const CookingAssistantScreen = () => {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProps>();
  const { name, instructions, food_image, matched_ingredients, missing_ingredients } = params;

  const [currentStep, setCurrentStep] = useState(0);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(true);
  const [playing, setPlaying] = useState(false);

  const steps = (instructions || []).map(parseStep);
  const totalSteps = steps.length;
  const hasSteps = totalSteps > 0;
  const current = hasSteps ? steps[currentStep] : null;

  useEffect(() => {
    const fetchVideo = async () => {
      try {
        const res = await ApiClient.get<{ videoId: string | null }>(
          `/meals/youtube-video?name=${encodeURIComponent(name)}`,
        );
        if (res.data.videoId) {
          setVideoId(res.data.videoId);
          setPlaying(true);
        }
      } catch {
        // video fetch failed, show fallback
      } finally {
        setVideoLoading(false);
      }
    };
    fetchVideo();
  }, [name]);

  const goNext = () => { if (currentStep < totalSteps - 1) setCurrentStep((s) => s + 1); };
  const goPrev = () => { if (currentStep > 0) setCurrentStep((s) => s - 1); };

  const renderVideoFrame = () => {
    if (videoLoading) {
      return (
        <View className="w-full h-full bg-gray-200 justify-center items-center">
          <ActivityIndicator size="large" color="#194132" />
          <Text className="text-gray-400 text-xs mt-2">Finding video...</Text>
        </View>
      );
    }
    if (videoId) {
      return (
        <YoutubePlayer
          height={240}
          videoId={videoId}
          play={playing}
          initialPlayerParams={{ autoplay: 1 }}
          onChangeState={(state: string) => {
            if (state === "ended") setPlaying(false);
          }}
          webViewProps={{
            allowsInlineMediaPlayback: true,
            allowsFullscreenVideo: true,
            mediaPlaybackRequiresUserAction: false,
          }}
        />
      );
    }
    return (
      <View className="w-full h-full bg-gray-200 justify-center items-center">
        {food_image ? (
          <Image source={{ uri: food_image }} className="w-full h-full" resizeMode="cover" />
        ) : (
          <Ionicons name="restaurant-outline" size={48} color="#9ca3af" />
        )}
      </View>
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-[#EEF8F5]">
      {/* Header */}
      <View className="flex-row items-center justify-between px-4 pt-2 pb-3">
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center shadow-sm"
        >
          <Ionicons name="chevron-back" size={20} color="#374151" />
        </TouchableOpacity>
        <Text className="text-base font-bold text-gray-800 flex-1 text-center" numberOfLines={1}>
          {name}
        </Text>
        <View className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center">
          <Ionicons name="hardware-chip-outline" size={20} color="#194132" />
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Video frame */}
        <View className="mx-4 rounded-2xl overflow-hidden bg-gray-200" style={{ height: 240 }}>
          {renderVideoFrame()}
        </View>

        {/* Video note */}
        <View className="mx-4 mt-2 flex-row items-center gap-1.5">
          <Ionicons name="information-circle-outline" size={15} color="#6b7280" />
          <Text className="text-sm text-gray-400 flex-1">
            Use this video as guidance alongside the step-by-step instructions below.
          </Text>
        </View>

        {/* Ingredient summary cards */}
        <View className="flex-row gap-3 mx-4 mt-4">
          {/* You have */}
          <View className="flex-1 bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <View className="flex-row items-center gap-2 mb-3">
              <View className="w-7 h-7 rounded-full bg-green-100 items-center justify-center">
                <Ionicons name="checkmark" size={14} color="#16a34a" />
              </View>
              <Text className="text-base font-bold text-gray-800">You have</Text>
            </View>
            {matched_ingredients && matched_ingredients.length > 0 ? (
              matched_ingredients.map((ing, i) => (
                <View key={i} className="flex-row items-center gap-2 mb-2">
                  <View className="w-2 h-2 rounded-full bg-green-400" />
                  <Text className="text-sm text-gray-600 flex-1" numberOfLines={1}>{ing}</Text>
                </View>
              ))
            ) : (
              <Text className="text-sm text-gray-400">None matched</Text>
            )}
          </View>

          {/* You need */}
          <View className="flex-1 bg-white rounded-2xl p-4 shadow-sm border border-gray-100">
            <View className="flex-row items-center gap-2 mb-3">
              <View className="w-7 h-7 rounded-full bg-orange-100 items-center justify-center">
                <Ionicons name="cart-outline" size={14} color="#ea580c" />
              </View>
              <Text className="text-base font-bold text-gray-800">You need</Text>
            </View>
            {missing_ingredients && missing_ingredients.length > 0 ? (
              missing_ingredients.map((ing, i) => (
                <View key={i} className="flex-row items-center gap-2 mb-2">
                  <View className="w-2 h-2 rounded-full bg-orange-400" />
                  <Text className="text-sm text-gray-600 flex-1" numberOfLines={1}>{ing}</Text>
                </View>
              ))
            ) : (
              <Text className="text-sm text-gray-400">All ingredients available!</Text>
            )}
          </View>
        </View>

        {/* Instructions */}
        <View className="px-4 mt-5">
          <Text className="text-xl font-bold text-[#194132] mb-4">Instructions</Text>

          {hasSteps && current ? (
            <View className="bg-white rounded-2xl p-5 shadow-sm">
              {current.label ? (
                <Text className="text-lg font-bold text-gray-800 mb-4">{current.label}</Text>
              ) : null}
              {current.content
                .split(/(?<=[.!?])\s+/)
                .filter((s) => s.trim().length > 0)
                .map((sentence, i) => (
                  <View key={i} className="flex-row items-start mb-4">
                    <View className="w-2.5 h-2.5 rounded-full bg-[#E8763A] mt-1.5 mr-3 shrink-0" />
                    <Text className="text-base text-gray-600 flex-1 leading-6">{sentence.trim()}</Text>
                  </View>
                ))}
            </View>
          ) : (
            <View className="bg-white rounded-2xl p-5 shadow-sm items-center">
              <Ionicons name="document-text-outline" size={40} color="#d1d5db" />
              <Text className="text-gray-400 mt-3 text-sm text-center">
                No instructions available for this recipe
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Navigation Controls */}
      <View className="absolute bottom-0 left-0 right-0 px-5 pb-8 pt-4 bg-[#EEF8F5] border-t border-gray-200">
        {totalSteps > 1 ? (
          <View className="flex-row items-center justify-between">
            <TouchableOpacity
              onPress={goPrev}
              disabled={currentStep === 0}
              className={`px-8 py-3 rounded-full border ${currentStep === 0 ? "border-gray-200 bg-gray-100" : "border-gray-300 bg-white"}`}
            >
              <Text className={`font-semibold ${currentStep === 0 ? "text-gray-300" : "text-gray-600"}`}>
                Previous
              </Text>
            </TouchableOpacity>

            <View className="flex-row gap-1.5 flex-wrap justify-center flex-1 mx-2">
              {steps.slice(0, 7).map((_, i) => (
                <TouchableOpacity key={i} onPress={() => setCurrentStep(i)}>
                  <View className={`rounded-full ${i === currentStep ? "w-3 h-3 bg-[#194132]" : "w-2 h-2 bg-gray-300"}`} />
                </TouchableOpacity>
              ))}
              {totalSteps > 7 && (
                <Text className="text-xs text-gray-400 self-center">{currentStep + 1}/{totalSteps}</Text>
              )}
            </View>

            <TouchableOpacity
              onPress={currentStep === totalSteps - 1 ? () => navigation.goBack() : goNext}
              className="px-8 py-3 rounded-full bg-[#194132]"
            >
              <Text className="text-white font-semibold">
                {currentStep === totalSteps - 1 ? "Done" : "Next"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity onPress={() => navigation.goBack()} className="bg-[#194132] rounded-full py-4 items-center">
            <Text className="text-white font-bold text-base">Done</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
};

export default CookingAssistantScreen;
