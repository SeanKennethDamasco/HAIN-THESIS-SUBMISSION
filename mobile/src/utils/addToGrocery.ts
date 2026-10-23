import { groceryApi } from "../api/groceryApi";
import { isLocalId } from "./offlineSync";
import { useGroceryStore } from "../store/groceryStore";
import { pickGroceryFolder } from "../store/groceryPickerStore";
import { hainAlert } from "../components/hainAlert";
import { getApiErrorMessage } from "../api/errorMessage";
import { handlePlanLimitError } from "./planUpsell";

// iOS can't present the result alert while the picker modal is still
// animating out.
const waitForSheetToClose = () => new Promise((resolve) => setTimeout(resolve, 300));

/**
 * The one "add an ingredient to my grocery list" flow, used from the feed,
 * recipe details, Ino and Browse Meal. Asks which folder to use (or lets the
 * user create one), saves the item into it, and only then reports success.
 * Items saved without a folder never showed up in the Grocery tab.
 *
 * Returns true once the item is saved (or queued offline), false when the
 * user cancelled or the save failed.
 */
export async function addIngredientToGrocery(
  name: string,
  options?: { quantity?: string; unit?: string; silent?: boolean },
): Promise<boolean> {
  const trimmed = name.trim();
  if (!trimmed) return false;

  const folder = await pickGroceryFolder(trimmed);
  if (!folder) return false;
  await waitForSheetToClose();

  try {
    const created = await groceryApi.addGroceryItem({
      name: trimmed,
      category: folder.category !== "No Category" ? folder.category : undefined,
      quantity: options?.quantity || undefined,
      unit: options?.quantity ? options?.unit : undefined,
      notes: JSON.stringify({ folderId: folder.id, category: folder.category }),
    });

    const store = useGroceryStore.getState();
    const current = store.folders.find((f) => f.id === folder.id);
    store.updateFolderItemCount(folder.id, (current?.itemCount ?? 0) + 1);

    if (!options?.silent) {
      hainAlert(
        "Added to Grocery List!",
        isLocalId(created?.grocery_item_id)
          ? `"${trimmed}" was saved to "${folder.name}" on this phone and will sync when you're back online.`
          : `"${trimmed}" was added to "${folder.name}".`,
      );
    }
    return true;
  } catch (error) {
    if (!handlePlanLimitError(error)) {
      hainAlert("Couldn't Add Item", getApiErrorMessage(error, "Please try again."));
    }
    return false;
  }
}

/** Adds several ingredients to one folder, picked once. Returns how many saved. */
export async function addIngredientsToGrocery(names: string[]): Promise<number> {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (clean.length === 0) return 0;

  const folder = await pickGroceryFolder(clean.length === 1 ? clean[0] : `${clean.length} ingredients`);
  if (!folder) return 0;
  await waitForSheetToClose();

  let saved = 0;
  try {
    for (const item of clean) {
      await groceryApi.addGroceryItem({
        name: item,
        category: folder.category !== "No Category" ? folder.category : undefined,
        notes: JSON.stringify({ folderId: folder.id, category: folder.category }),
      });
      saved += 1;
    }
  } catch (error) {
    if (!handlePlanLimitError(error)) hainAlert(
      "Couldn't Add All Items",
      `${saved} of ${clean.length} saved. ${getApiErrorMessage(error, "Please try again.")}`,
    );
  }

  const store = useGroceryStore.getState();
  const current = store.folders.find((f) => f.id === folder.id);
  store.updateFolderItemCount(folder.id, (current?.itemCount ?? 0) + saved);

  if (saved === clean.length) {
    hainAlert("Added to Grocery List!", `${saved} item${saved === 1 ? "" : "s"} added to "${folder.name}".`);
  }
  return saved;
}
