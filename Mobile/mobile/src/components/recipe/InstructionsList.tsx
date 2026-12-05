import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from "../Text";

interface InstructionsListProps {
  instructions: string[];
}

export const InstructionsList: React.FC<InstructionsListProps> = ({
  instructions,
}) => {
  return (
    <View style={styles.container}>
      {instructions.map((instruction, index) => (
        <View key={index} style={styles.item}>
          <View style={styles.stepNumber}>
            <Text style={styles.stepText}>{index + 1}</Text>
          </View>
          <Text style={styles.instructionText}>{instruction}</Text>
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 8,
  },
  item: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  stepNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#194132',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  stepText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  instructionText: {
    flex: 1,
    fontSize: 16,
    color: '#374151',
    lineHeight: 24,
  },
});

export default InstructionsList;
