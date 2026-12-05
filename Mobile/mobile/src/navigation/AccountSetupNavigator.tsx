import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import AccountSetupScreen from "../screens/AccountSetup/AccountSetupScreen";

const Stack = createNativeStackNavigator();

export const AccountSetupNavigator = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
      }}
    >
      <Stack.Screen name="AccountSetupFlow" component={AccountSetupScreen} />
    </Stack.Navigator>
  );
};

export default AccountSetupNavigator;
