import React, { useEffect } from "react";
import { View } from "react-native";
import Image from "../../components/CachedImage";

interface SplashScreenProps {
  onFinish: () => void;
}

const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onFinish();
    }, 2500);

    return () => clearTimeout(timer);
  }, [onFinish]);

  return (
    <View className="flex-1 bg-white justify-center items-center">
      <Image
        source={require("../../../assets/images/hain_logo.png")}
        style={{ width: 200, height: 200 }}
        resizeMode="contain"
      />
    </View>
  );
};

export default SplashScreen;
