# HAIN AI evaluation results

Generated 2026-10-15 16:01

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
| **Actual Contains** | TP = 101 | FN = 0 |
| **Actual Safe** | FP = 4 | TN = 47 |

| Precision | Recall | F1 score | Accuracy |
|---|---|---|---|
| 96.2% | 100.0% | 98.1% | 97.4% |

Misclassified (4):

- "Santan (Coco Jam with Pili Nuts)" / Peanuts — expected safe, HAIN said contains
- "Sisig Kapampangan" / Egg — expected safe, HAIN said contains
- "Insalata tiepida di polpo e patate" / Fish — expected safe, HAIN said contains
- "Ham And Barley Soup" / Wheat — expected safe, HAIN said contains

## Meal suggestion relevance

Test cases: 0  ·  Positive class: **Relevant / suggested**

| | Predicted Relevant / suggested | Predicted Not relevant / not suggested |
|---|---|---|
| **Actual Relevant / suggested** | TP = 0 | FN = 0 |
| **Actual Not relevant / not suggested** | FP = 0 | TN = 0 |

| Precision | Recall | F1 score | Accuracy |
|---|---|---|---|
| 0.0% | 0.0% | 0.0% | 0.0% |
