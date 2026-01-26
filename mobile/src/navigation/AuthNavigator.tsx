import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AuthStackParamList } from './types';

// Import screens
import ImprovedLoginScreen from '../screens/Auth/ImprovedLoginScreen';
import ImprovedRegisterScreen from '../screens/Auth/ImprovedRegisterScreen';

const Stack = createNativeStackNavigator<AuthStackParamList>();

export const AuthNavigator = () => {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="Login" component={ImprovedLoginScreen} />
      <Stack.Screen name="Register" component={ImprovedRegisterScreen} />
    </Stack.Navigator>
  );
};

export default AuthNavigator;
