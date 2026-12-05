import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from "../Text";
import { Ingredient } from '../../api/recipesApi';
import { useFormatAmount } from '../../utils/formatAmount';

interface IngredientListProps {
  ingredients: Ingredient[];
}

export const IngredientList: React.FC<IngredientListProps> = ({ ingredients }) => {
  const fmtAmount = useFormatAmount();
  return (
    <View style={styles.container}>
      {ingredients.map((ingredient, index) => (
        <View key={index} style={styles.item}>
          <View style={styles.bullet} />
          <Text style={styles.text}>
            <Text style={styles.amount}>
              {fmtAmount(ingredient.amount)} {ingredient.unit}
            </Text>{' '}
            {ingredient.name}
            {ingredient.notes && (
              <Text style={styles.notes}> ({ingredient.notes})</Text>
            )}
          </Text>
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
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#194132',
    marginTop: 8,
    marginRight: 12,
  },
  text: {
    flex: 1,
    fontSize: 16,
    color: '#374151',
    lineHeight: 24,
  },
  amount: {
    fontWeight: '600',
    color: '#1f2937',
  },
  notes: {
    fontStyle: 'italic',
    color: '#6b7280',
  },
});

export default IngredientList;
