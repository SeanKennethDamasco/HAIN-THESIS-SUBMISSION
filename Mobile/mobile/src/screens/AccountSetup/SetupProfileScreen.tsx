import React from "react";
import { View, TouchableOpacity } from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { AccountSetupStackParamList } from "../../navigation/types";

type Nav = NativeStackNavigationProp<
  AccountSetupStackParamList,
  "SetupProfile"
>;

const SetupProfileScreen = () => {
  const navigation = useNavigation<Nav>();

  return (
    <View className="flex-1 bg-white">
      {/* Header */}

      {/* 
      Progress Bar
      <View className="px-6 mb-8">
        <View className="h-2 bg-gray-200 rounded-full">
          <View
            className="h-2 bg-primary-500 rounded-full"
            style={{ width: "0%" }}
          />
        </View>
      </View> */}

      {/* Content */}
      <View className="flex-1 px-6 justify-center items-center">
        {/* <Image
          source={require("../../../assets/images/accountcreatelogo.png")} // or your image path
          className=" mb-4"
          resizeMode="contain"
        /> */}
        <Text className="text-5xl font-bold text-gray-800 text-center mb-4">
          Welcome to Hainnnnnnn!
        </Text>
        <Text className="text-base text-gray-500 text-center mb-2">
          Let’s create your profile to help you find meaningful recipe that
          matches to your taste.
        </Text>
      </View>

      {/* Bottom Button */}
      <View className="px-6 pb-10">
        <TouchableOpacity
          className="bg-amber-500 rounded-xl py-4 items-center"
          onPress={() => navigation.navigate("SelectLanguage")}
        >
          <Text className="text-white text-2xl font-semibold">Continue</Text>
        </TouchableOpacity>

        <Text className=" mt-20 text-center">
          Your information is secure with us and will only be used to help you
          find best matches
        </Text>
      </View>
    </View>
  );
};

export default SetupProfileScreen;
