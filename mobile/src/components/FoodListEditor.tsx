import React, { useEffect, useMemo, useState } from "react";
import { View, TouchableOpacity, ScrollView, TextInput, ActivityIndicator } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";
import KeyboardAvoidingView from "./KeyboardAvoidingView";
import { SkeletonChips } from "./Skeleton";
import { hainAlert } from "./hainAlert";
import { useTheme } from "../hooks/useTheme";
import { useUIStore } from "../store/uiStore";
import { sanitizeFoodNameInput } from "../utils/validation";
import { matchesFoodSearch } from "../utils/foodSearch";
import { containsBlockedWord } from "../constants/blockedWords";
import { useFoodWords, validateIngredientName } from "../utils/ingredientName";

/**
 * Settings-style editor for a list of foods (Allergens, Disliked Foods):
 * a plain checklist grouped into sections, search to add anything else,
 * custom entries listed under "Added by you", and one Save button.
 * Selected = filled dark-green checkbox; rows stay plain (no tint, no
 * border) — same look as onboarding.
 */

export type FoodOption = {
  /** Saved value — keep stable (the server matches on these names). */
  value: string;
  /** Short examples under the name, e.g. "Cheese, butter, yogurt". */
  hint?: string;
};

export type FoodSection = { title: string; options: FoodOption[] };

type Props = {
  title: string;
  intro: string;
  /** Shown under the list, e.g. the allergen safety note. */
  note?: string;
  sections: FoodSection[];
  /** Extra names offered when searching. */
  searchExtras: string[];
  /** Labels that are diets, not foods ("vegan") — refused with a message. */
  dietaryLabels: Set<string>;
  searchPlaceholder: string;
  addedTitle: string;
  saved: string[];
  isFetching: boolean;
  onSave: (values: string[]) => Promise<void>;
  savedMessage: string;
};

const BRAND = "#194132";
const MAX_RESULTS = 8;
// Foods whose word is otherwise skipped as a unit ("3 cloves of garlic").
const EXACT_FOOD_NAMES = new Set(["cloves", "clove"]);

/**
 * Why a typed entry can't be added, or null if it's fine — offensive
 * words, symbols, gibberish or not a food. Same rules as the server
 * (validateFoodList), which checks again on Save.
 */
function entryError(name: string, foodWords: Set<string> | null): string | null {
  const value = name.trim();
  if (!value) return null;
  if (containsBlockedWord(value)) return "That word isn't allowed. Please use a food name.";
  if (/[,;]/.test(value)) return "Add one food at a time.";
  if (EXACT_FOOD_NAMES.has(value.toLowerCase())) return null;
  const error = validateIngredientName(value, foodWords);
  if (!error) return null;
  if (error.includes("doesn't look like a food")) return "That doesn't look like a food. Check the spelling.";
  return error.replace("Ingredient name", "Name").replace("ingredient name", "food name");
}

export default function FoodListEditor({
  title,
  intro,
  note,
  sections,
  searchExtras,
  dietaryLabels,
  searchPlaceholder,
  addedTitle,
  saved,
  isFetching,
  onSave,
  savedMessage,
}: Props) {
  const navigation = useNavigation();
  const theme = useTheme();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);
  const [selected, setSelected] = useState<string[]>(saved);
  const [query, setQuery] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const foodWords = useFoodWords();
  // Saved entries that aren't foods (added before this check existed).
  const [removedCount, setRemovedCount] = useState(0);

  useFocusEffect(
    React.useCallback(() => {
      setTabBarHidden(true);
      return () => setTabBarHidden(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const lower = (s: string) => s.trim().toLowerCase();
  // Names the app offers (lists + search) — trusted, never re-checked.
  const offered = useMemo(
    () => new Set([...sections.flatMap((s) => s.options.map((o) => lower(o.value))), ...searchExtras.map(lower)]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sections, searchExtras],
  );

  // Load the saved list, leaving out anything that isn't a food (checked
  // again once the food vocabulary arrives). Save then cleans the account.
  const savedKey = JSON.stringify(saved);
  const isValidSaved = (s: string) => offered.has(lower(s)) || !entryError(s, foodWords);
  useEffect(() => {
    const keep = saved.filter(isValidSaved);
    setSelected(keep);
    setRemovedCount(saved.length - keep.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);
  // The vocabulary can arrive after the screen opens: drop newly-caught
  // junk without undoing anything the user already changed.
  useEffect(() => {
    if (!foodWords) return;
    setSelected((prev) => prev.filter(isValidSaved));
    setRemovedCount(saved.filter((s) => !isValidSaved(s)).length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foodWords]);

  const isSelected = (value: string) => selected.some((s) => lower(s) === lower(value));
  const listed = useMemo(
    () => new Set(sections.flatMap((s) => s.options.map((o) => lower(o.value)))),
    [sections],
  );
  // Entries that aren't one of the listed options (typed or from search).
  const customEntries = selected.filter((s) => !listed.has(lower(s)));

  const toggle = (value: string) =>
    setSelected((prev) =>
      prev.some((s) => lower(s) === lower(value))
        ? prev.filter((s) => lower(s) !== lower(value))
        : [...prev, value],
    );

  const add = (raw: string) => {
    const value = raw.trim();
    if (!value) return;
    if (dietaryLabels.has(lower(value))) {
      hainAlert("Not a food", "Add a specific food or ingredient. Diets go in Dietary Choices.");
      return;
    }
    // Typed entries must be a real, clean food name.
    if (!offered.has(lower(value)) && entryError(value, foodWords)) return;
    if (!isSelected(value)) setSelected((prev) => [...prev, value]);
    setQuery("");
  };

  const term = query.trim();
  const results = useMemo(() => {
    if (!term) return [];
    const names = [...sections.flatMap((s) => s.options.map((o) => o.value)), ...searchExtras];
    const unique = [...new Map(names.map((n) => [lower(n), n])).values()];
    return unique.filter((n) => matchesFoodSearch(n, term)).slice(0, MAX_RESULTS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, sections, searchExtras]);
  const exactMatch = results.some((r) => lower(r) === lower(term));
  const termError = term && !exactMatch && !offered.has(lower(term)) ? entryError(term, foodWords) : null;

  const hasChanged =
    JSON.stringify([...saved].map(lower).sort()) !== JSON.stringify([...selected].map(lower).sort());

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSave(selected);
      hainAlert("Saved", savedMessage);
    } catch (error: any) {
      hainAlert("Couldn't save", error?.response?.data?.error || "Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  // ── Pieces ────────────────────────────────────────────────────────────────

  const SectionLabel = ({ children }: { children: string }) => (
    <Text
      style={{
        fontSize: 12,
        fontWeight: "600",
        color: theme.textMuted,
        textTransform: "uppercase",
        letterSpacing: 0.6,
        marginTop: 24,
        marginBottom: 8,
        marginHorizontal: 20,
      }}
    >
      {children}
    </Text>
  );

  const Card = ({ children }: { children: React.ReactNode }) => (
    <View style={{ marginHorizontal: 16, backgroundColor: theme.bgCard, borderRadius: 14, overflow: "hidden" }}>
      {children}
    </View>
  );

  const Checkbox = ({ on }: { on: boolean }) => (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: 6,
        borderWidth: on ? 0 : 1.5,
        borderColor: theme.textFaint,
        backgroundColor: on ? BRAND : "transparent",
        alignItems: "center",
        justifyContent: "center",
        marginRight: 14,
      }}
    >
      {on && <Ionicons name="checkmark" size={16} color="#fff" />}
    </View>
  );

  const rowStyle = (isLast: boolean) => ({
    flexDirection: "row" as const,
    alignItems: "center" as const,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: isLast ? 0 : 1,
    borderBottomColor: theme.borderSubtle,
  });

  const OptionRow = ({ option, isLast }: { option: FoodOption; isLast: boolean }) => {
    const on = isSelected(option.value);
    return (
      <TouchableOpacity
        onPress={() => toggle(option.value)}
        activeOpacity={0.6}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={option.hint ? `${option.value}, ${option.hint}` : option.value}
        style={rowStyle(isLast)}
      >
        <Checkbox on={on} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, color: theme.text }}>{option.value}</Text>
          {!!option.hint && (
            <Text style={{ fontSize: 13, color: theme.textFaint, marginTop: 2 }}>{option.hint}</Text>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  if (isFetching) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.bgSurface }}>
        <SkeletonChips count={12} style={{ paddingTop: 56 }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bgSurface }} edges={["top", "bottom"]}>
      {/* Header — same as the other Settings screens */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
          paddingVertical: 14,
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
        }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ marginRight: 12 }} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={26} color={theme.text} />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: theme.text }}>{title}</Text>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 140 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={{ fontSize: 15, lineHeight: 21, color: theme.textMuted, marginHorizontal: 20, marginTop: 18 }}>
            {intro}
          </Text>
          {removedCount > 0 && (
            <View style={{ flexDirection: "row", marginHorizontal: 20, marginTop: 10 }}>
              <Ionicons name="information-circle-outline" size={16} color={theme.textMuted} style={{ marginRight: 6, marginTop: 1 }} />
              <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, color: theme.textMuted }}>
                {removedCount === 1
                  ? "We removed 1 entry that isn't a food. Tap Save to update your list."
                  : `We removed ${removedCount} entries that aren't foods. Tap Save to update your list.`}
              </Text>
            </View>
          )}

          {/* Search to add anything not listed */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              marginHorizontal: 16,
              marginTop: 16,
              paddingHorizontal: 14,
              height: 46,
              borderRadius: 12,
              backgroundColor: theme.bgCard,
            }}
          >
            <Ionicons name="search-outline" size={18} color={theme.textFaint} />
            <TextInput
              style={{ flex: 1, marginLeft: 8, fontSize: 15, color: theme.text }}
              placeholder={searchPlaceholder}
              placeholderTextColor={theme.textFaint}
              value={query}
              onChangeText={(t) => setQuery(sanitizeFoodNameInput(t))}
              returnKeyType="done"
              onSubmitEditing={() => add(query)}
              autoCorrect={false}
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={theme.textFaint} />
              </TouchableOpacity>
            )}
          </View>

          {term ? (
            <>
              <SectionLabel>Results</SectionLabel>
              <Card>
                {results.map((name, i) => {
                  const on = isSelected(name);
                  return (
                    <TouchableOpacity
                      key={name}
                      onPress={() => (on ? toggle(name) : add(name))}
                      activeOpacity={0.6}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      style={rowStyle(i === results.length - 1 && exactMatch)}
                    >
                      <Checkbox on={on} />
                      <Text style={{ flex: 1, fontSize: 16, color: theme.text }}>{name}</Text>
                    </TouchableOpacity>
                  );
                })}
                {!exactMatch && termError && (
                  // Can't be added — say why instead of offering it.
                  <View style={rowStyle(true)} accessibilityLiveRegion="polite">
                    <Ionicons name="close-circle-outline" size={22} color={theme.textFaint} style={{ marginRight: 14 }} />
                    <Text style={{ flex: 1, fontSize: 14, color: theme.textMuted }}>{termError}</Text>
                  </View>
                )}
                {!exactMatch && !termError && (
                  <TouchableOpacity onPress={() => add(term)} activeOpacity={0.6} style={rowStyle(true)}>
                    <Ionicons name="add" size={22} color={BRAND} style={{ marginRight: 14 }} />
                    <Text style={{ flex: 1, fontSize: 16, color: BRAND, fontWeight: "600" }} numberOfLines={1}>
                      Add “{term}”
                    </Text>
                  </TouchableOpacity>
                )}
              </Card>
            </>
          ) : (
            <>
              {sections.map((section) => (
                <View key={section.title}>
                  <SectionLabel>{section.title}</SectionLabel>
                  <Card>
                    {section.options.map((option, i) => (
                      <OptionRow key={option.value} option={option} isLast={i === section.options.length - 1} />
                    ))}
                  </Card>
                </View>
              ))}

              {customEntries.length > 0 && (
                <>
                  <SectionLabel>{addedTitle}</SectionLabel>
                  <Card>
                    {customEntries.map((name, i) => (
                      <View key={name} style={rowStyle(i === customEntries.length - 1)}>
                        <Checkbox on />
                        <Text style={{ flex: 1, fontSize: 16, color: theme.text }}>{name}</Text>
                        <TouchableOpacity
                          onPress={() => toggle(name)}
                          hitSlop={10}
                          accessibilityLabel={`Remove ${name}`}
                        >
                          <Ionicons name="close" size={20} color={theme.textFaint} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </Card>
                </>
              )}

              {!!note && (
                <View style={{ flexDirection: "row", marginHorizontal: 20, marginTop: 16 }}>
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color={theme.textFaint}
                    style={{ marginRight: 6, marginTop: 1 }}
                  />
                  <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 18, color: theme.textFaint }}>{note}</Text>
                </View>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Save */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: 16,
          paddingTop: 12,
          paddingBottom: 34,
          backgroundColor: theme.bgSurface,
        }}
      >
        <TouchableOpacity
          onPress={handleSave}
          disabled={isSaving || !hasChanged}
          activeOpacity={0.85}
          style={{
            backgroundColor: BRAND,
            borderRadius: 14,
            paddingVertical: 16,
            alignItems: "center",
            opacity: isSaving || !hasChanged ? 0.4 : 1,
          }}
        >
          {isSaving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={{ color: "#fff", fontSize: 16, fontWeight: "600" }}>
              {selected.length > 0 ? `Save (${selected.length})` : "Save"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
