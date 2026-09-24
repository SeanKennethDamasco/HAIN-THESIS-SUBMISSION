import React, { useRef, useState } from "react";
import {
  View,
  Dimensions,
  FlatList,
  TouchableOpacity,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";

const { width } = Dimensions.get("window");

interface OnboardingSlide {
  id: string;
  title: string;
  description: string;
  image: any;
}

const slides: OnboardingSlide[] = [
  {
    id: "1",
    title: "Say Goodbye to Anong Ulam?",
    description:
      "Your AI-powered meal planning companion for Filipino households\n\nHAIN helps you plan your meals effortlessly and make the most of what's in your pantry",
    image: require("../../../assets/images/family-meal-7 1.png"),
  },
  {
    id: "2",
    title: "Personalized Meal Suggestions Just for You!",
    description:
      "AI-powered recommendations based on your preferences\n\nHAIN understands your wants and your dietary preferences. Our AI assistant will suggest perfect meals!",
    image: require("../../../assets/images/entry_logo.png"),
  },
  {
    id: "3",
    title: "Share your favorite recipes and discover new ones!",
    description:
      "Post your own recipes, browse community favorites, save the ones you love, and get inspired by Filipino dishes from home cooks just like you.\n\nCooking is better when we do it together!",
    image: require("../../../assets/images/entry_logo2.png"),
  },
  {
    id: "4",
    title: "Keep Track of Everything You Need",
    description:
      "From pantry to grocery list, we've got you covered!\n\nLog your pantry ingredients, get automatic grocery lists based on your meal plans, and never forget what you need to buy. Kitchen management made easy!",
    image: require("../../../assets/images/entry_logo3.png"),
  },
];

interface OnboardingScreenProps {
  onComplete?: () => void;
}

const OnboardingScreen = ({ onComplete }: OnboardingScreenProps) => {
  const navigation = useNavigation();
  const [currentIndex, setCurrentIndex] = useState(0);
  const flatListRef = useRef<FlatList>(null);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const scrollPosition = event.nativeEvent.contentOffset.x;
    const index = Math.round(scrollPosition / width);
    setCurrentIndex(index);
  };

  const handleNext = () => {
    if (currentIndex < slides.length - 1) {
      const nextIndex = currentIndex + 1;
      flatListRef.current?.scrollToOffset({
        offset: nextIndex * width,
        animated: true,
      });
      setCurrentIndex(nextIndex);
    } else {
      onComplete?.();
      navigation.navigate("Auth" as never);
    }
  };

  const handleSkip = () => {
    onComplete?.();
    navigation.navigate("Auth" as never);
  };

  const renderSlideContent = ({ item }: { item: OnboardingSlide }) => (
    <View style={{ width }} className="flex-1 justify-center px-6">
      <View className="items-center mb-10">
        <Image
          source={item.image}
          style={{ width: width * 0.75, height: 280 }}
          resizeMode="contain"
        />
      </View>

      <View className="items-center">
        <Text className="text-2xl font-bold text-primary-800 text-center mb-4 px-2 leading-8">
          {item.title}
        </Text>
        <Text className="text-sm text-gray-500 text-center leading-6 px-2">
          {item.description}
        </Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-white">
      {/* FIXED HEADER */}
      <View className="flex-row justify-between items-center px-6 py-4">
        <View className="flex-row items-center gap-2">
          <Image
            source={require("../../../assets/images/hain_logo.png")}
            className=" w-20 h-20"
            resizeMode="contain"
          />
          {/* <Text className="text-2xl font-bold text-gray-800 italic">HAIN</Text> */}
        </View>
        <TouchableOpacity onPress={handleSkip}>
          <Text className="text-base text-gray-500 font-medium">Skip</Text>
        </TouchableOpacity>
      </View>

      {/* SLIDING CONTENT */}
      <View className="flex-1">
        <FlatList
          ref={flatListRef}
          data={slides}
          renderItem={renderSlideContent}
          keyExtractor={(item) => item.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          bounces={false}
        />
      </View>

      {/* FIXED FOOTER */}
      <View className="px-6 pb-10 pt-5">
        <View className="flex-row justify-center gap-2 mb-6">
          {slides.map((_, index) => (
            <View
              key={index}
              className={`h-1 rounded-full ${
                index === currentIndex
                  ? "w-8 bg-secondary-500"
                  : "w-6 bg-gray-300"
              }`}
            />
          ))}
        </View>

        <TouchableOpacity
          className="bg-secondary-500 rounded-xl py-4 items-center"
          onPress={handleNext}
        >
          <Text className="text-white text-base font-semibold">
            {currentIndex === slides.length - 1 ? "Get Started" : "Next"}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default OnboardingScreen;
