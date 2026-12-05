import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';

interface ContainerProps {
  children: React.ReactNode;
  style?: ViewStyle;
  padding?: boolean;
}

export const Container: React.FC<ContainerProps> = ({
  children,
  style,
  padding = true,
}) => {
  return (
    <View style={[styles.container, padding && styles.padding, style]}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  padding: {
    paddingHorizontal: 16,
  },
});

export default Container;
