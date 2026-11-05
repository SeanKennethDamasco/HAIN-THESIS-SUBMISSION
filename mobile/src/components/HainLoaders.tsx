import React, { createContext, useContext, useEffect, useState } from "react";
import { Animated, Easing, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Text from "./Text";
import { useTheme } from "../hooks/useTheme";
import { useReducedMotion } from "../hooks/useReducedMotion";

/**
 * HAIN-branded loaders, drawn from plain views so they need no extra
 * packages. Brand green #194132 + orange #CD6C37, Montserrat text.
 *
 *   <CookingPotLoader />         // kaldero: lid rattles, steam rises, flame flickers
 *                                //   used by AuthLoadingOverlay (sign in / sign up)
 *   <IngredientBowlLoader />     // pantry ingredients drop into a bowl, one by one
 *   <MealSuggestionsLoader />    // bowl + rotating "what's happening" captions,
 *                                //   used while AI meal suggestions load
 *   <InoPlanningLoader />        // Ino whisking, thinking of dishes, a week filling in
 *   <MealPlanLoader />           // Ino + captions, used while an AI meal plan generates
 *   <GroceryBagLoader />         // ingredients drop into a grocery bag, check badge pops
 *   <GroceryAddLoader />         // bag + captions, used while grocery items are saved
 *
 * All animation runs on the native driver (transform + opacity only) and
 * stops when the OS "reduce motion" setting is on.
 */

const GREEN = "#194132";
const GREEN_DARK = "#123226";
const GREEN_SOFT = "#c2d4cb";
const STEAM = "#9bbaa9";
const CREAM = "#e6ece9";

/**
 * "onDark": the loader is drawn straight on a dark, dimmed backdrop (see
 * LoadingModal), so rims/lids/handles turn cream and text turns white to
 * keep the green art and captions readable.
 */
export type LoaderTone = "default" | "onDark";
export const LoaderToneContext = createContext<LoaderTone>("default");
export const useLoaderTone = () => useContext(LoaderToneContext);

/** Text colors for a caption under a loader, for the current tone. */
export function useLoaderTextColors() {
  const theme = useTheme();
  const onDark = useLoaderTone() === "onDark";
  return {
    title: onDark ? "#ffffff" : theme.text,
    caption: onDark ? "rgba(255,255,255,0.82)" : theme.textMuted,
    // Soft shadow so white text holds up over light content behind the dim.
    shadow: onDark
      ? { textShadowColor: "rgba(0,0,0,0.35)", textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } }
      : null,
  };
}
const ORANGE = "#CD6C37";
const ORANGE_SOFT = "#f4a87d";

/** Loops `value` from 0 to `to` forever (unless reduced motion is on). */
function useLoop(value: Animated.Value, duration: number, reduced: boolean, to = 1) {
  useEffect(() => {
    if (reduced) {
      value.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(value, { toValue: to, duration, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [value, duration, reduced, to]);
}

/* ------------------------------------------------------------------ */
/* Cooking pot (kaldero)                                               */
/* ------------------------------------------------------------------ */

export function CookingPotLoader({ size = 1 }: { size?: number }) {
  const onDark = useLoaderTone() === "onDark";
  const trim = onDark ? CREAM : GREEN_DARK; // lid + handles
  const reduced = useReducedMotion();
  const cycle = useState(() => new Animated.Value(0))[0]; // lid + steam, 0 → 1
  const flame = useState(() => new Animated.Value(0))[0]; // flicker, 0 → 1
  useLoop(cycle, 1500, reduced);
  useLoop(flame, 520, reduced);

  // Lid: rests, pops up, rattles, settles.
  const lidKeys = [0, 0.22, 0.34, 0.44, 0.54, 0.68, 1];
  const lidY = cycle.interpolate({ inputRange: lidKeys, outputRange: [0, 0, -10, -6, -9, 0, 0] });
  const lidTilt = cycle.interpolate({
    inputRange: lidKeys,
    outputRange: ["0deg", "0deg", "-9deg", "6deg", "-5deg", "0deg", "0deg"],
  });

  // Flames: three tongues flickering out of phase (a triangle wave per tongue).
  const flick = (lo: number, hi: number) =>
    flame.interpolate({ inputRange: [0, 0.5, 1], outputRange: [lo, hi, lo] });
  const flames = [flick(0.75, 1.1), flick(1.15, 0.8), flick(0.85, 1.2)];

  return (
    <View style={{ width: 120, height: 116, alignItems: "center", transform: [{ scale: size }] }}>
      {/* Steam — three wisps released while the lid is up */}
      {[0, 1, 2].map((j) => {
        const a = 0.24 + j * 0.08;
        const keys = [a, a + 0.12, a + 0.4, a + 0.56];
        return (
          <Animated.View
            key={j}
            style={{
              position: "absolute",
              top: 18,
              left: 44 + j * 13,
              width: 7,
              height: 20,
              borderRadius: 4,
              backgroundColor: onDark ? "rgba(255,255,255,0.8)" : STEAM,
              opacity: reduced ? 0.6 : cycle.interpolate({ inputRange: keys, outputRange: [0, 0.95, 0.4, 0], extrapolate: "clamp" }),
              transform: [
                { translateY: cycle.interpolate({ inputRange: [a, a + 0.56], outputRange: [8, -18], extrapolate: "clamp" }) },
                {
                  translateX: cycle.interpolate({
                    inputRange: [a, a + 0.28, a + 0.56],
                    outputRange: [0, j === 1 ? 2 : j === 0 ? -3 : 3, 0],
                    extrapolate: "clamp",
                  }),
                },
              ],
            }}
          />
        );
      })}

      {/* Handles */}
      <View style={{ position: "absolute", top: 56, left: 10, width: 16, height: 9, borderRadius: 5, backgroundColor: trim }} />
      <View style={{ position: "absolute", top: 56, right: 10, width: 16, height: 9, borderRadius: 5, backgroundColor: trim }} />

      {/* Pot body */}
      <View
        style={{
          position: "absolute",
          top: 48,
          left: 22,
          width: 76,
          height: 44,
          backgroundColor: GREEN,
          borderTopLeftRadius: 6,
          borderTopRightRadius: 6,
          borderBottomLeftRadius: 22,
          borderBottomRightRadius: 22,
          overflow: "hidden",
        }}
      >
        {/* Orange band, as on the brand cards */}
        <View style={{ position: "absolute", top: 12, left: 0, right: 0, height: 5, backgroundColor: ORANGE }} />
        {/* Shine */}
        <View style={{ position: "absolute", top: 21, left: 10, width: 6, height: 16, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.18)" }} />
      </View>

      {/* Lid + orange knob */}
      <Animated.View
        style={{
          position: "absolute",
          top: 38,
          left: 18,
          width: 84,
          height: 18,
          alignItems: "center",
          transform: [{ translateY: reduced ? 0 : lidY }, { rotate: reduced ? "0deg" : lidTilt }],
        }}
      >
        <View style={{ width: 18, height: 8, borderTopLeftRadius: 9, borderTopRightRadius: 9, backgroundColor: ORANGE }} />
        <View style={{ width: 84, height: 10, borderRadius: 5, backgroundColor: trim }} />
      </Animated.View>

      {/* Burner flames */}
      <View style={{ position: "absolute", top: 98, flexDirection: "row", gap: 9, alignItems: "flex-end" }}>
        {flames.map((scaleY, k) => (
          // A square with one sharp corner, turned 45° → a teardrop pointing up.
          // Scaled from its base so the tip flickers while the base stays put.
          <Animated.View
            key={k}
            style={{
              width: k === 1 ? 12 : 10,
              height: k === 1 ? 12 : 10,
              backgroundColor: k === 1 ? ORANGE : ORANGE_SOFT,
              borderTopLeftRadius: 0,
              borderTopRightRadius: 7,
              borderBottomLeftRadius: 7,
              borderBottomRightRadius: 7,
              transform: [
                { translateY: 6 },
                { scaleY: reduced ? 1 : scaleY },
                { translateY: -6 },
                { rotate: "45deg" },
              ],
            }}
          />
        ))}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Ingredient bowl                                                     */
/* ------------------------------------------------------------------ */

const INGREDIENTS = [
  require("../../assets/images/vegetable_orange.png"),
  require("../../assets/images/poultry_orange.png"),
  require("../../assets/images/seafood_orange.png"),
  require("../../assets/images/meat_orange.png"),
  require("../../assets/images/Fruits_orange.png"),
];
const DROP_MS = 850; // one ingredient per DROP_MS
const LAND = 0.6; // where in its slot an ingredient reaches the rim

/** Builds a piecewise input/output pair repeated once per ingredient slot. */
function perSlot(keys: number[], values: number[]) {
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  INGREDIENTS.forEach((_, i) => {
    keys.forEach((k, n) => {
      inputRange.push(i + k);
      outputRange.push(values[n]);
    });
  });
  return { inputRange, outputRange, extrapolate: "clamp" as const };
}

/**
 * Pantry ingredients drop one by one into a vessel that squashes a little
 * and throws off sparks on each landing. "bowl" for meal suggestions, "bag"
 * (grocery bag with a check badge that pops) for adding grocery items.
 */
function DropInLoader({ vessel }: { vessel: "bowl" | "bag" }) {
  const reduced = useReducedMotion();
  const { isDark } = useTheme();
  const t = useState(() => new Animated.Value(0))[0]; // 0 → INGREDIENTS.length
  useLoop(t, DROP_MS * INGREDIENTS.length, reduced, INGREDIENTS.length);

  const onDark = useLoaderTone() === "onDark";
  const rim = onDark ? CREAM : isDark ? "#4d856d" : GREEN_DARK;
  const isBag = vessel === "bag";
  // Geometry per vessel: where the opening is and how far items fall.
  const g = isBag
    ? { box: 140, vesselTop: 58, vesselH: 80, sparkTop: 50, fall: [-38, 34, 52] }
    : { box: 122, vesselTop: 66, vesselH: 56, sparkTop: 58, fall: [-38, 30, 46] };

  // Vessel squashes a little each time something lands in it.
  const squash = t.interpolate(perSlot([LAND - 0.02, LAND + 0.06, LAND + 0.2], [1, 0.9, 1]));
  const stretch = t.interpolate(perSlot([LAND - 0.02, LAND + 0.06, LAND + 0.2], [1, 1.05, 1]));
  // Sparks pop off the rim on landing.
  const sparkOpacity = t.interpolate(perSlot([LAND, LAND + 0.08, LAND + 0.35], [0, 1, 0]));
  const sparkLift = t.interpolate(perSlot([LAND, LAND + 0.35], [0, -16]));
  // Bag's check badge pops on landing ("added").
  const badgePop = t.interpolate(perSlot([LAND, LAND + 0.08, LAND + 0.28], [1, 1.3, 1]));

  return (
    <View style={{ width: 150, height: g.box, alignItems: "center" }}>
      {/* Bag handle sits behind everything so items drop through it */}
      {isBag && (
        <View
          style={{
            position: "absolute",
            top: 36,
            width: 46,
            height: 30,
            borderWidth: 4,
            borderBottomWidth: 0,
            borderColor: ORANGE,
            borderTopLeftRadius: 23,
            borderTopRightRadius: 23,
          }}
        />
      )}

      {/* Falling ingredients (behind the vessel so they drop "into" it) */}
      {INGREDIENTS.map((src, i) => {
        const fall = [i, i + LAND, i + LAND + 0.18];
        return (
          <Animated.Image
            key={i}
            source={src}
            resizeMode="contain"
            style={{
              position: "absolute",
              top: 34,
              width: 34,
              height: 34,
              opacity: reduced
                ? i === 1 ? 1 : 0
                : t.interpolate({
                    inputRange: [i - 0.001, i, i + 0.12, i + LAND + 0.1, i + LAND + 0.18],
                    outputRange: [0, 0, 1, 1, 0],
                    extrapolate: "clamp",
                  }),
              transform: reduced
                ? []
                : [
                    { translateY: t.interpolate({ inputRange: fall, outputRange: g.fall, extrapolate: "clamp" }) },
                    {
                      rotate: t.interpolate({
                        inputRange: fall,
                        outputRange: i % 2 ? ["-30deg", "12deg", "20deg"] : ["30deg", "-12deg", "-20deg"],
                        extrapolate: "clamp",
                      }),
                    },
                  ],
            }}
          />
        );
      })}

      {/* Sparks */}
      {[-1, 0, 1].map((d) => (
        <Animated.View
          key={d}
          style={{
            position: "absolute",
            top: g.sparkTop,
            left: 75 - 3 + d * 34,
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: d === 0 ? ORANGE : GREEN_SOFT,
            opacity: reduced ? 0 : sparkOpacity,
            transform: [{ translateY: sparkLift }, { translateX: Animated.multiply(sparkLift, -0.4 * d) }],
          }}
        />
      ))}

      {/* Vessel, squashing from its base */}
      <Animated.View
        style={{
          position: "absolute",
          top: g.vesselTop,
          width: 132,
          height: g.vesselH,
          alignItems: "center",
          transform: reduced
            ? []
            : [{ translateY: g.vesselH / 2 }, { scaleY: squash }, { scaleX: stretch }, { translateY: -g.vesselH / 2 }],
        }}
      >
        {isBag ? (
          <>
            {/* Folded top + bag body */}
            <View style={{ width: 104, height: 12, borderRadius: 4, backgroundColor: rim }} />
            <View
              style={{
                marginTop: -2,
                width: 96,
                height: 70,
                backgroundColor: GREEN,
                borderTopLeftRadius: 3,
                borderTopRightRadius: 3,
                borderBottomLeftRadius: 14,
                borderBottomRightRadius: 14,
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
              }}
            >
              <View style={{ position: "absolute", top: 10, left: 12, width: 5, height: 22, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.18)" }} />
              <Animated.View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: CREAM,
                  alignItems: "center",
                  justifyContent: "center",
                  transform: [{ scale: reduced ? 1 : badgePop }],
                }}
              >
                <Ionicons name="checkmark" size={18} color={ORANGE} />
              </Animated.View>
            </View>
          </>
        ) : (
          <>
            <View style={{ width: 132, height: 12, borderRadius: 6, backgroundColor: rim }} />
            <View
              style={{
                marginTop: -4,
                width: 116,
                height: 46,
                backgroundColor: GREEN,
                borderBottomLeftRadius: 58,
                borderBottomRightRadius: 58,
                overflow: "hidden",
              }}
            >
              <View style={{ position: "absolute", top: 10, left: 0, right: 0, height: 5, backgroundColor: ORANGE }} />
              <View style={{ position: "absolute", top: 20, left: 18, width: 5, height: 12, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.18)" }} />
            </View>
          </>
        )}
      </Animated.View>
    </View>
  );
}

export function IngredientBowlLoader() {
  return <DropInLoader vessel="bowl" />;
}

export function GroceryBagLoader() {
  return <DropInLoader vessel="bag" />;
}

/* ------------------------------------------------------------------ */
/* Meal suggestions: bowl + captions                                   */
/* ------------------------------------------------------------------ */

const STEP_MS = 2200;

/**
 * Title + a caption that steps through `steps` (stopping on the last one),
 * then switches to `slowText` after `slowAfterMs`.
 */
function LoaderCaptions({
  title,
  steps,
  slowText,
  slowAfterMs,
}: {
  title: string;
  steps: string[];
  slowText: string;
  slowAfterMs: number;
}) {
  const colors = useLoaderTextColors();
  const [step, setStep] = useState(0);
  const [isSlow, setIsSlow] = useState(false);
  const fade = useState(() => new Animated.Value(1))[0];

  useEffect(() => {
    const interval = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: 160, useNativeDriver: true }).start(() => {
        // Stop on the last step instead of wrapping back to the first.
        setStep((s) => Math.min(s + 1, steps.length - 1));
        Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
      });
    }, STEP_MS);
    const slow = setTimeout(() => setIsSlow(true), slowAfterMs);
    return () => {
      clearInterval(interval);
      clearTimeout(slow);
    };
  }, [fade, steps.length, slowAfterMs]);

  return (
    <>
      <Text className="mt-4 text-base font-montserrat-semibold text-center" style={[{ color: colors.title }, colors.shadow]}>
        {title}
      </Text>
      <Animated.View style={{ opacity: fade }} accessibilityLiveRegion="polite">
        <Text className="mt-1 text-sm font-montserrat text-center" style={[{ color: colors.caption }, colors.shadow]}>
          {isSlow ? slowText : steps[step]}
        </Text>
      </Animated.View>
    </>
  );
}

const MEAL_SUGGESTION_STEPS = [
  "Checking your pantry…",
  "Matching Filipino recipes…",
  "Checking your preferences…",
  "Plating your suggestions…",
];

export function MealSuggestionsLoader({
  title = "Finding meals from your pantry",
  steps = MEAL_SUGGESTION_STEPS,
}: {
  title?: string;
  steps?: string[];
}) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} style={{ alignItems: "center" }}>
      <IngredientBowlLoader />
      <LoaderCaptions title={title} steps={steps} slowText="Ino is still cooking — almost there." slowAfterMs={9000} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Ino thinking + cooking (meal plan)                                  */
/* ------------------------------------------------------------------ */

const INO_ROBOT = require("../../assets/images/inoRobot.png");
// What Ino is "thinking about" — cycles inside the thought cloud.
const THOUGHTS = [
  require("../../assets/images/poultry_orange.png"),
  require("../../assets/images/vegetable_orange.png"),
  require("../../assets/images/seafood_orange.png"),
  require("../../assets/images/Pasta_orange.png"),
  require("../../assets/images/meat_orange.png"),
];
const THOUGHT_MS = 1100;
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_MS = 380; // one day "planned" per DAY_MS

/**
 * Ino (chef robot with whisk + bowl) bobs and rocks as if whisking, thought
 * bubbles rise into a cloud where dishes take turns popping up, and a week
 * of day pills fills in orange one by one.
 */
export function InoPlanningLoader() {
  const reduced = useReducedMotion();
  const onDark = useLoaderTone() === "onDark";
  const { isDark } = useTheme();

  const bob = useState(() => new Animated.Value(0))[0]; // 0 → 1
  const think = useState(() => new Animated.Value(0))[0]; // 0 → THOUGHTS.length
  const week = useState(() => new Animated.Value(0))[0]; // 0 → DAYS.length + 2
  useLoop(bob, 1600, reduced);
  useLoop(think, THOUGHT_MS * THOUGHTS.length, reduced, THOUGHTS.length);
  useLoop(week, DAY_MS * (DAYS.length + 2), reduced, DAYS.length + 2);

  const cloud = onDark || isDark ? CREAM : "#ffffff";
  const cloudEdge = onDark || isDark ? "transparent" : "#e5e7eb";
  const pillBase = onDark ? "rgba(255,255,255,0.22)" : isDark ? "#2c2c2e" : "#e5e7eb";
  const dayText = onDark ? "rgba(255,255,255,0.75)" : isDark ? "#8e8e93" : "#6b7280";

  const inoY = bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -6, 0] });
  const inoTilt = bob.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: ["0deg", "-3deg", "0deg", "3deg", "0deg"],
  });
  // Thought dots pulse bottom → top, like "…" rising out of Ino's head.
  const dot = (offset: number) =>
    think.interpolate({
      inputRange: THOUGHTS.flatMap((_, i) => [i, i + offset, i + offset + 0.25, i + 1]),
      outputRange: THOUGHTS.flatMap(() => [0.35, 0.35, 1, 0.35]),
      extrapolate: "clamp",
    });

  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ width: 220, height: 178 }}>
        {/* Ino */}
        <Animated.Image
          source={INO_ROBOT}
          resizeMode="contain"
          style={{
            position: "absolute",
            left: 22,
            top: 46,
            width: 120,
            height: 132,
            transform: reduced ? [] : [{ translateY: inoY }, { rotate: inoTilt }],
          }}
        />

        {/* Thought dots rising toward the cloud */}
        {[
          { left: 128, top: 62, size: 8, offset: 0.05 },
          { left: 140, top: 46, size: 12, offset: 0.2 },
        ].map((d, k) => (
          <Animated.View
            key={k}
            style={{
              position: "absolute",
              left: d.left,
              top: d.top,
              width: d.size,
              height: d.size,
              borderRadius: d.size / 2,
              backgroundColor: cloud,
              borderWidth: 1,
              borderColor: cloudEdge,
              opacity: reduced ? 1 : dot(d.offset),
            }}
          />
        ))}

        {/* Thought cloud: three overlapping puffs + body */}
        <Animated.View
          style={{
            position: "absolute",
            left: 140,
            top: 0,
            width: 78,
            height: 50,
            transform: reduced ? [] : [{ scale: bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.04, 1] }) }],
          }}
        >
          <View style={{ position: "absolute", left: 4, top: 12, width: 34, height: 34, borderRadius: 17, backgroundColor: cloud, borderWidth: 1, borderColor: cloudEdge }} />
          <View style={{ position: "absolute", left: 22, top: 2, width: 38, height: 38, borderRadius: 19, backgroundColor: cloud, borderWidth: 1, borderColor: cloudEdge }} />
          <View style={{ position: "absolute", left: 42, top: 12, width: 32, height: 32, borderRadius: 16, backgroundColor: cloud, borderWidth: 1, borderColor: cloudEdge }} />
          {/* Fill over the inner edges so the puffs read as one cloud */}
          <View style={{ position: "absolute", left: 14, top: 18, width: 50, height: 26, borderRadius: 13, backgroundColor: cloud }} />

          {/* Dishes Ino is thinking about */}
          {THOUGHTS.map((src, i) => (
            <Animated.Image
              key={i}
              source={src}
              resizeMode="contain"
              style={{
                position: "absolute",
                left: 25,
                top: 10,
                width: 28,
                height: 28,
                opacity: reduced
                  ? i === 0 ? 1 : 0
                  : think.interpolate({
                      inputRange: [i - 0.001, i, i + 0.15, i + 0.85, i + 1],
                      outputRange: [0, 0, 1, 1, 0],
                      extrapolate: "clamp",
                    }),
                transform: reduced
                  ? []
                  : [
                      {
                        scale: think.interpolate({
                          inputRange: [i, i + 0.15, i + 0.85, i + 1],
                          outputRange: [0.5, 1, 1, 0.8],
                          extrapolate: "clamp",
                        }),
                      },
                    ],
              }}
            />
          ))}
        </Animated.View>
      </View>

      {/* The week being planned */}
      <View style={{ flexDirection: "row", gap: 6, marginTop: 6 }}>
        {DAYS.map((d, k) => (
          <View key={k} style={{ alignItems: "center", gap: 4 }}>
            <View style={{ width: 22, height: 8, borderRadius: 4, backgroundColor: pillBase, overflow: "hidden" }}>
              <Animated.View
                style={{
                  ...{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
                  backgroundColor: ORANGE,
                  opacity: reduced
                    ? 0
                    : week.interpolate({
                        inputRange: [k, k + 0.4, DAYS.length + 1.4, DAYS.length + 2],
                        outputRange: [0, 1, 1, 0],
                        extrapolate: "clamp",
                      }),
                }}
              />
            </View>
            <Text className="text-[10px] font-montserrat-medium" style={{ color: dayText }}>
              {d}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const MEAL_PLAN_STEPS = [
  "Thinking about your week…",
  "Picking dishes for each meal…",
  "Mixing up the flavors…",
  "Plating your meal plan…",
];

export function MealPlanLoader({
  title = "Ino is cooking up your plan",
  steps = MEAL_PLAN_STEPS,
}: {
  title?: string;
  steps?: string[];
}) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} style={{ alignItems: "center" }}>
      <InoPlanningLoader />
      <LoaderCaptions
        title={title}
        steps={steps}
        slowText="Ino is still thinking — good plans take a moment."
        slowAfterMs={12000}
      />
    </View>
  );
}

const GROCERY_STEPS = ["Packing it in your bag…", "Saving to this list…"];

export function GroceryAddLoader({ count = 1 }: { count?: number }) {
  const title = count > 1 ? `Adding ${count} items to your list` : "Adding to your grocery list";
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={title} style={{ alignItems: "center" }}>
      <GroceryBagLoader />
      <LoaderCaptions
        title={title}
        steps={GROCERY_STEPS}
        slowText="Still saving — hang on a moment."
        slowAfterMs={8000}
      />
    </View>
  );
}
