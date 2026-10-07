# HAIN AI evaluation results

Generated 2026-10-06 15:30

## Pantry ingredient matching

Test cases: 100  ·  Positive class: **Have**

| | Predicted Have | Predicted Missing |
|---|---|---|
| **Actual Have** | TP = 58 | FN = 0 |
| **Actual Missing** | FP = 3 | TN = 39 |

| Precision | Recall | F1 score | Accuracy |
|---|---|---|---|
| 95.1% | 100.0% | 97.5% | 97.0% |

Misclassified (3):

- "peanut butter" with pantry [peanut, sugar] — expected missing, HAIN said have
- "brown sugar" with pantry [sugar, salt] — expected missing, HAIN said have
- "bread crumbs" with pantry [bread, egg] — expected missing, HAIN said have

## Allergen detection

Test cases: 152  ·  Positive class: **Contains**

| | Predicted Contains | Predicted Safe |
|---|---|---|
| **Actual Contains** | TP = 45 | FN = 56 |
| **Actual Safe** | FP = 7 | TN = 44 |

| Precision | Recall | F1 score | Accuracy |
|---|---|---|---|
| 86.5% | 44.6% | 58.8% | 58.6% |

Misclassified (63):

- "Adobong Labong" / Soybean — expected contains, HAIN said safe
- "Pinakro" / Milk — expected safe, HAIN said contains
- "American Chili con Carne" / Milk — expected contains, HAIN said safe
- "Siopao" / Shellfish — expected contains, HAIN said safe
- "Siopao" / Soybean — expected contains, HAIN said safe
- "Fried Noodles" / Peanuts — expected contains, HAIN said safe
- "Fried Noodles" / Soybean — expected contains, HAIN said safe
- "Batso nga Tabungao" / Fish — expected contains, HAIN said safe
- "Lechon Kawali (Crispy Pan-Fried Roasted Pork)" / Soybean — expected contains, HAIN said safe
- "Suman Ilocano" / Milk — expected safe, HAIN said contains
- "Adobong Bisaya (Visayan Crispy Fried Pork Adobo)" / Soybean — expected contains, HAIN said safe
- "Agogo" / Milk — expected contains, HAIN said safe
- "Green Bean and Mozzarella Salad" / Milk — expected contains, HAIN said safe
- "Vitello Tonnato" / Celery — expected contains, HAIN said safe
- "Lasagna" / Milk — expected contains, HAIN said safe
- "Lasagna" / Wheat — expected contains, HAIN said safe
- "Pork Chops in Adobo Sauce" / Milk — expected contains, HAIN said safe
- "Chicken Bicol Express" / Milk — expected safe, HAIN said contains
- "Bibimbap-Style Spiced Rice" / Sesame — expected contains, HAIN said safe
- "Bibimbap-Style Spiced Rice" / Soybean — expected contains, HAIN said safe
- "Chivito" / Milk — expected contains, HAIN said safe
- "Chivito" / Wheat — expected contains, HAIN said safe
- "Napa Cabbage Tofu Soup (OC)" / Soybean — expected contains, HAIN said safe
- "Tonkatsu" / Wheat — expected contains, HAIN said safe
- "Pea Soup" / Milk — expected contains, HAIN said safe
- "Cheesy ticnap notnac" / Wheat — expected contains, HAIN said safe
- "Korean Pork Belly BBQ (Samgyeopsal-Gui)" / Soybean — expected contains, HAIN said safe
- "Antipasto Salad" / Milk — expected contains, HAIN said safe
- "Antipasto Salad" / Wheat — expected contains, HAIN said safe
- "Chinese Sauteed Fresh Vegetables" / Soybean — expected contains, HAIN said safe
- "Panyalam" / Milk — expected safe, HAIN said contains
- "Curacha" / Milk — expected contains, HAIN said safe
- "Beans And Macaroni (Pasta Con Fagioli) (Hearty Italian Peasant Dish)" / Wheat — expected contains, HAIN said safe
- "Spaghetti Cacio e Pepe" / Milk — expected contains, HAIN said safe
- "Spaghetti Cacio e Pepe" / Wheat — expected contains, HAIN said safe
- "Spaghetti all' Amatriciana" / Wheat — expected contains, HAIN said safe
- "Spaghetti all' Amatriciana" / Milk — expected contains, HAIN said safe
- "Italian Stew" / Milk — expected contains, HAIN said safe
- "Italian Stew" / Wheat — expected contains, HAIN said safe
- "Bisteg Damulag" / Soybean — expected contains, HAIN said safe
- "Traditional Filipino Lumpia" / Wheat — expected contains, HAIN said safe
- "Traditional Filipino Lumpia" / Soybean — expected contains, HAIN said safe
- "Davao Humba" / Shellfish — expected contains, HAIN said safe
- "Davao Humba" / Soybean — expected contains, HAIN said safe
- "ADOBONG BABOY" / Soybean — expected contains, HAIN said safe
- "Sisig Kapampangan" / Soybean — expected contains, HAIN said safe
- "Sisig Kapampangan" / Egg — expected safe, HAIN said contains
- "Arroz Caldo(Chix-Rice Soup)" / Fish — expected contains, HAIN said safe
- "Hotteok (Sweet Korean Pancakes)" / Wheat — expected contains, HAIN said safe
- "Hotteok (Sweet Korean Pancakes)" / Peanuts — expected contains, HAIN said safe
- "Insalata tiepida di polpo e patate" / Shellfish — expected contains, HAIN said safe
- "Insalata tiepida di polpo e patate" / Fish — expected safe, HAIN said contains
- "Laing Pasta with Grilled Prawns" / Milk — expected contains, HAIN said safe
- "Laing Pasta with Grilled Prawns" / Wheat — expected contains, HAIN said safe
- "Filipino Beef Giniling (Afritada Style)" / Soybean — expected contains, HAIN said safe
- "Ham And Barley Soup" / Celery — expected contains, HAIN said safe
- "Adobong Utong" / Soybean — expected contains, HAIN said safe
- "Pancit Bato" / Fish — expected contains, HAIN said safe
- "Onigiri" / Soybean — expected contains, HAIN said safe
- "Cheese Rabokki (Spicy Korean Rice Cakes)" / Milk — expected contains, HAIN said safe
- "Kilawing Isda" / Milk — expected safe, HAIN said contains
- "Beef Steak" / Wheat — expected contains, HAIN said safe
- "Beef Steak" / Soybean — expected contains, HAIN said safe

## Meal suggestion relevance

Test cases: 0  ·  Positive class: **Relevant / suggested**

| | Predicted Relevant / suggested | Predicted Not relevant / not suggested |
|---|---|---|
| **Actual Relevant / suggested** | TP = 0 | FN = 0 |
| **Actual Not relevant / not suggested** | FP = 0 | TN = 0 |

| Precision | Recall | F1 score | Accuracy |
|---|---|---|---|
| 0.0% | 0.0% | 0.0% | 0.0% |
