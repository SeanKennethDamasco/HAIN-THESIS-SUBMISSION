import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AppState, Animated, Easing, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Text from "../Text";
import SafeBoundary from "../SafeBoundary";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import { useTheme } from "../../hooks/useTheme";
import {
  EyeShape,
  INO_H,
  INO_W,
  InoBody,
  InoBowlArm,
  InoEyes,
  InoHat,
  InoHead,
  InoMouth,
  InoWhiskArm,
  MouthShape,
  PIVOT,
} from "./InoRig";

/**
 * Ino, alive: HAIN's chef robot as a little companion.
 *
 * Idle: breathes, sways, blinks at random, and now and then glances around,
 * hops, twirls the whisk or tilts its head. After a while with nothing
 * happening it dozes off (and wakes, surprised, when poked).
 *
 * Reactions (play them from the parent):
 *   const ino = useRef<InoMascotHandle>(null);
 *   <InoMascot ref={ino} size={54} active={isFocused} />
 *   ino.current?.play("excited", "Ooh, looks tasty!");
 *   ino.current?.setScrolling(true);   // eyes follow the feed
 *   ino.current?.nudge();              // "something happened" (keeps it awake)
 *
 * States: idle · greeting · happy · excited · celebrating · sleeping · surprised.
 * `state` can also be passed as a prop (e.g. "sleeping") for a lasting mood.
 *
 * Built from InoRig's vector parts with the core Animated API on the native
 * driver (no extra packages). Loops and timers only run while `active` and
 * the app is in the foreground; Reduce Motion keeps expressions + messages
 * but drops the movement.
 */

export type InoState = "idle" | "greeting" | "happy" | "excited" | "celebrating" | "sleeping" | "surprised";

export type InoMascotHandle = {
  /** Play a reaction (or "sleeping"/"idle"), optionally with a speech bubble. */
  play: (state: InoState, message?: string) => void;
  /** Note user activity: resets the doze timer (and wakes Ino if asleep). */
  nudge: () => void;
  /** While the feed scrolls, Ino watches it. */
  setScrolling: (scrolling: boolean) => void;
  /** Speech bubble only. */
  say: (message: string) => void;
};

type Props = {
  /** Height in points (width follows Ino's proportions). */
  size?: number;
  /** Lasting mood. Reactions return to this. */
  state?: "idle" | "sleeping";
  /** Run animations (e.g. only while the screen is focused). */
  active?: boolean;
  /** Doze off after this long without a nudge/reaction. 0 = never. */
  sleepAfterMs?: number;
  /** Lines Ino picks from when tapped. */
  tapMessages?: string[];
  onPress?: () => void;
};

const GREEN = "#194132";
const ORANGE = "#CD6C37";
const ORANGE_SOFT = "#f4a87d";
const CREAM = "#e6ece9";
const SAGE = "#9bbaa9";

const DEFAULT_TAP = ["Hehe, that tickles!", "Kain tayo!", "Hungry yet?", "What are we cooking?"];

/** How long each reaction holds before Ino settles back to idle (ms). */
const REACTION_MS: Record<Exclude<InoState, "idle" | "sleeping">, number> = {
  greeting: 2100,
  happy: 1500,
  excited: 1500,
  celebrating: 2700,
  surprised: 1100,
};

const FACES: Record<InoState, { eyes: EyeShape; mouth: MouthShape }> = {
  idle: { eyes: "open", mouth: "smile" },
  greeting: { eyes: "happy", mouth: "grin" },
  happy: { eyes: "happy", mouth: "open" },
  excited: { eyes: "hearts", mouth: "open" },
  celebrating: { eyes: "happy", mouth: "open" },
  sleeping: { eyes: "closed", mouth: "flat" },
  surprised: { eyes: "wide", mouth: "o" },
};

type Effect = "sparkles" | "hearts" | "confetti" | "bang" | null;

const rand = (a: number, b: number) => a + Math.random() * (b - a);
// Unique, increasing keys for one-shot overlays (Date.now() repeats within a ms).
let overlaySeq = 0;
const nextKey = () => ++overlaySeq;
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
// Any animated number node (value, interpolation or sum) → "Ndeg".
const deg = (v: Animated.Value | Animated.AnimatedInterpolation<number> | Animated.AnimatedAddition) =>
  (v as Animated.Value).interpolate({ inputRange: [-360, 360], outputRange: ["-360deg", "360deg"] });
const timing = (v: Animated.Value, toValue: number, duration: number, easing = Easing.inOut(Easing.quad)) =>
  Animated.timing(v, { toValue, duration, easing, useNativeDriver: true });

const InoMascotInner = forwardRef<InoMascotHandle, Props>(function InoMascot(
  { size = 56, state = "idle", active = true, sleepAfterMs = 45000, tapMessages = DEFAULT_TAP, onPress },
  ref,
) {
  const reduced = useReducedMotion();
  const theme = useTheme();
  const s = size / INO_H; // canvas → points
  const W = INO_W * s;
  const H = size;

  // ── Animated values (all native-driver) ───────────────────────────────
  const v = useState(() => ({
    breath: new Animated.Value(0), // idle loop 0 → 1 → 0
    sway: new Animated.Value(0), // idle loop 0 → 1
    blink: new Animated.Value(1), // 1 open, 0.08 shut
    lookX: new Animated.Value(0),
    lookY: new Animated.Value(0),
    jump: new Animated.Value(0), // whole body, canvas units (negative = up)
    squash: new Animated.Value(1),
    headRot: new Animated.Value(0), // degrees
    headY: new Animated.Value(0),
    armRot: new Animated.Value(0),
    hatRot: new Animated.Value(0),
    hatY: new Animated.Value(0),
    bowlY: new Animated.Value(0),
    droop: new Animated.Value(0), // 0 awake → 1 asleep
  }))[0];

  const [face, setFace] = useState(FACES.idle);
  const [effect, setEffect] = useState<{ kind: Effect; key: number }>({ kind: null, key: 0 });
  const [bubble, setBubble] = useState<{ text: string; key: number } | null>(null);
  const [asleep, setAsleep] = useState(state === "sleeping");
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  const running = active && appActive;

  const mood = useRef<InoState>(state === "sleeping" ? "sleeping" : "idle");
  const busy = useRef(false); // a reaction is playing
  const reaction = useRef<Animated.CompositeAnimation | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const sleepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const faceRef = useRef(face);
  useEffect(() => {
    faceRef.current = face;
  }, [face]);

  const later = (ms: number, fn: () => void) => {
    const t = setTimeout(fn, ms);
    timers.current.push(t);
    return t;
  };
  const clearLater = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  // ── App foreground / background ───────────────────────────────────────
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => setAppActive(st === "active"));
    return () => sub.remove();
  }, []);

  // ── Face changes happen inside a blink, so nothing "snaps" ────────────
  const changeFace = useCallback(
    (next: { eyes: EyeShape; mouth: MouthShape }) => {
      const cur = faceRef.current;
      if (cur.eyes === next.eyes && cur.mouth === next.mouth) return;
      faceRef.current = next; // so a quick second change compares against this one
      if (reduced) {
        setFace(next);
        return;
      }
      timing(v.blink, 0.08, 70, Easing.in(Easing.quad)).start(() => {
        setFace(next);
        timing(v.blink, 1, 120, Easing.out(Easing.quad)).start();
      });
    },
    [reduced, v.blink],
  );

  // ── Speech bubble ─────────────────────────────────────────────────────
  const say = useCallback((text: string) => {
    if (!text) return;
    if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
    setBubble({ text, key: nextKey() });
    bubbleTimer.current = setTimeout(() => setBubble(null), Math.max(1900, text.length * 60));
  }, []);
  useEffect(() => () => {
    if (bubbleTimer.current) clearTimeout(bubbleTimer.current);
  }, []);

  // ── Settle every reaction channel back to rest (from wherever it is) ──
  const settle = useCallback(
    (ms = 260) =>
      Animated.parallel([
        timing(v.jump, 0, ms),
        timing(v.squash, 1, ms),
        timing(v.headRot, 0, ms),
        timing(v.headY, 0, ms),
        timing(v.armRot, 0, ms),
        timing(v.hatRot, 0, ms),
        timing(v.hatY, 0, ms),
        timing(v.bowlY, 0, ms),
        timing(v.lookX, 0, ms),
        timing(v.lookY, 0, ms),
      ]),
    [v],
  );

  // ── Sleep / wake ──────────────────────────────────────────────────────
  const fallAsleep = useCallback(() => {
    if (mood.current === "sleeping" && asleep) return;
    mood.current = "sleeping";
    setAsleep(true);
    reaction.current?.stop();
    changeFace(FACES.sleeping);
    if (!reduced) Animated.parallel([settle(400), timing(v.droop, 1, 900)]).start();
  }, [asleep, changeFace, reduced, settle, v.droop]);

  const wake = useCallback(() => {
    mood.current = state === "sleeping" ? "sleeping" : "idle";
    setAsleep(false);
    if (!reduced) timing(v.droop, 0, 350).start();
  }, [reduced, state, v.droop]);

  const armSleepTimer = useCallback(() => {
    if (sleepTimer.current) clearTimeout(sleepTimer.current);
    if (!sleepAfterMs || !running) return;
    sleepTimer.current = setTimeout(() => {
      if (!busy.current) fallAsleep();
    }, sleepAfterMs);
  }, [fallAsleep, running, sleepAfterMs]);

  // ── Reactions ─────────────────────────────────────────────────────────
  const play = useCallback(
    (next: InoState, message?: string) => {
      armSleepTimer();
      if (next === "sleeping") {
        fallAsleep();
        if (message) say(message);
        return;
      }
      const wasAsleep = mood.current === "sleeping";
      if (wasAsleep) wake();
      if (message) say(message);

      reaction.current?.stop(); // channels keep their current values
      clearLater();

      if (next === "idle") {
        busy.current = false;
        changeFace(FACES.idle);
        if (!reduced) settle().start();
        return;
      }

      busy.current = true;
      changeFace(FACES[next]);
      setEffect({
        kind:
          next === "excited"
            ? "hearts"
            : next === "celebrating"
              ? "confetti"
              : next === "surprised"
                ? "bang"
                : "sparkles",
        key: nextKey(),
      });

      if (!reduced) {
        const hop = (h: number, up = 150, down = 190) =>
          Animated.sequence([
            Animated.parallel([timing(v.jump, -h, up, Easing.out(Easing.quad)), timing(v.squash, 1.05, up)]),
            Animated.parallel([timing(v.jump, 0, down, Easing.in(Easing.quad)), timing(v.squash, 0.94, down)]),
            timing(v.squash, 1, 140, Easing.out(Easing.back(2))),
          ]);
        const wave = (times: number, amp = 22, ms = 170) =>
          Animated.sequence([
            timing(v.armRot, 38, 200, Easing.out(Easing.quad)),
            ...Array.from({ length: times }, () =>
              Animated.sequence([timing(v.armRot, 38 - amp, ms), timing(v.armRot, 38, ms)]),
            ),
            timing(v.armRot, 0, 260),
          ]);

        const anims: Record<Exclude<InoState, "idle" | "sleeping">, Animated.CompositeAnimation> = {
          // Wave hello with the whisk, head tilted, little hop.
          greeting: Animated.parallel([
            wave(3),
            Animated.sequence([timing(v.headRot, -7, 260), Animated.delay(1300), timing(v.headRot, 0, 300)]),
            Animated.sequence([Animated.delay(150), hop(8)]),
          ]),
          // Bouncy giggle; hat wobbles.
          happy: Animated.parallel([
            Animated.sequence([hop(10), hop(6)]),
            Animated.sequence([timing(v.hatRot, -9, 140), timing(v.hatRot, 7, 160), timing(v.hatRot, -4, 160), timing(v.hatRot, 0, 200)]),
            Animated.sequence([timing(v.headRot, 5, 200), timing(v.headRot, -4, 260), timing(v.headRot, 0, 260)]),
          ]),
          // Heart eyes, two quick hops, bowl jiggles.
          excited: Animated.parallel([
            Animated.sequence([hop(12, 120, 150), hop(9, 110, 140)]),
            Animated.sequence([timing(v.bowlY, -6, 120), timing(v.bowlY, 2, 140), timing(v.bowlY, -4, 120), timing(v.bowlY, 0, 160)]),
            Animated.sequence([timing(v.hatY, -8, 130), timing(v.hatY, 0, 220, Easing.out(Easing.back(2)))]),
          ]),
          // Big jumps, whisk in the air, hat pops off and lands.
          celebrating: Animated.parallel([
            Animated.sequence([hop(18, 170, 210), hop(14, 160, 200), hop(8)]),
            wave(4, 30, 150),
            Animated.sequence([
              Animated.parallel([timing(v.hatY, -26, 220, Easing.out(Easing.quad)), timing(v.hatRot, -18, 220)]),
              Animated.parallel([timing(v.hatY, 0, 300, Easing.bounce), timing(v.hatRot, 6, 300)]),
              timing(v.hatRot, 0, 200),
            ]),
          ]),
          // Startled jump back, eyes wide.
          surprised: Animated.parallel([
            Animated.sequence([
              Animated.parallel([timing(v.jump, -10, 110, Easing.out(Easing.quad)), timing(v.squash, 1.07, 110)]),
              Animated.parallel([timing(v.jump, 0, 220, Easing.out(Easing.bounce)), timing(v.squash, 1, 220)]),
            ]),
            Animated.sequence([timing(v.headRot, 6, 110), timing(v.headRot, 0, 400)]),
            Animated.sequence([timing(v.hatY, -7, 110), timing(v.hatY, 0, 300, Easing.bounce)]),
          ]),
        };
        reaction.current = anims[next];
        reaction.current.start();
      }

      later(REACTION_MS[next], () => {
        busy.current = false;
        setEffect({ kind: null, key: nextKey() });
        if (mood.current === "sleeping") {
          fallAsleep();
        } else {
          changeFace(FACES.idle);
          if (!reduced) settle(320).start();
        }
      });
    },
    [armSleepTimer, changeFace, fallAsleep, reduced, say, settle, v, wake],
  );

  const nudge = useCallback(() => {
    if (mood.current === "sleeping" && state !== "sleeping") {
      play("surprised");
      return;
    }
    armSleepTimer();
  }, [armSleepTimer, play, state]);

  const setScrolling = useCallback(
    (scrolling: boolean) => {
      if (scrolling) nudge();
      if (reduced || busy.current || mood.current === "sleeping") return;
      // Eyes drop to the feed and the head leans in a touch.
      Animated.parallel([
        timing(v.lookY, scrolling ? 3.5 : 0, 260),
        timing(v.lookX, 0, 260),
        timing(v.headRot, scrolling ? 3 : 0, 320),
      ]).start();
    },
    [nudge, reduced, v],
  );

  useImperativeHandle(ref, () => ({ play, nudge, setScrolling, say }), [play, nudge, setScrolling, say]);

  // Lasting mood from props.
  useEffect(() => {
    if (state === "sleeping") fallAsleep();
    else if (mood.current === "sleeping") play("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // ── Idle loops: breathing + sway (native, only while running) ─────────
  useEffect(() => {
    if (!running || reduced) return;
    const breath = Animated.loop(
      Animated.sequence([
        timing(v.breath, 1, asleep ? 2200 : 1600, Easing.inOut(Easing.sin)),
        timing(v.breath, 0, asleep ? 2200 : 1600, Easing.inOut(Easing.sin)),
      ]),
    );
    const sway = Animated.loop(timing(v.sway, 1, 6400, Easing.linear));
    breath.start();
    sway.start();
    return () => {
      breath.stop();
      sway.stop();
    };
  }, [running, reduced, asleep, v]);

  // ── Blinks at random (sometimes a double blink) ───────────────────────
  useEffect(() => {
    if (!running) return;
    let t: ReturnType<typeof setTimeout>;
    const schedule = () => {
      t = setTimeout(() => {
        const eyes = faceRef.current.eyes;
        if (eyes === "open" || eyes === "wide") {
          const once = Animated.sequence([timing(v.blink, 0.08, 70), timing(v.blink, 1, 110)]);
          (Math.random() < 0.2 ? Animated.sequence([once, Animated.delay(90), Animated.sequence([timing(v.blink, 0.08, 70), timing(v.blink, 1, 110)])]) : once).start();
        }
        schedule();
      }, rand(2400, 5800));
    };
    schedule();
    return () => clearTimeout(t);
  }, [running, v.blink]);

  // ── Little idle moments: glance, hop, whisk twirl, head tilt ──────────
  useEffect(() => {
    if (!running || reduced) return;
    let t: ReturnType<typeof setTimeout>;
    const schedule = () => {
      t = setTimeout(() => {
        if (!busy.current && mood.current !== "sleeping") {
          const which = pick(["glance", "glance", "whisk", "tilt", "hop"]);
          if (which === "glance") {
            const dir = Math.random() < 0.5 ? -1 : 1;
            Animated.sequence([timing(v.lookX, 4 * dir, 220), Animated.delay(rand(700, 1300)), timing(v.lookX, 0, 260)]).start();
          } else if (which === "whisk") {
            Animated.sequence([timing(v.armRot, 12, 160), timing(v.armRot, -6, 160), timing(v.armRot, 9, 150), timing(v.armRot, 0, 220)]).start();
          } else if (which === "tilt") {
            const dir = Math.random() < 0.5 ? -1 : 1;
            Animated.sequence([timing(v.headRot, 6 * dir, 300), Animated.delay(900), timing(v.headRot, 0, 360)]).start();
          } else {
            Animated.sequence([
              Animated.parallel([timing(v.jump, -5, 150, Easing.out(Easing.quad)), timing(v.squash, 1.03, 150)]),
              Animated.parallel([timing(v.jump, 0, 180, Easing.in(Easing.quad)), timing(v.squash, 0.97, 180)]),
              timing(v.squash, 1, 140),
            ]).start();
          }
        }
        schedule();
      }, rand(5000, 9500));
    };
    schedule();
    return () => clearTimeout(t);
  }, [running, reduced, v]);

  // ── Doze timer follows `running` ──────────────────────────────────────
  useEffect(() => {
    if (running) armSleepTimer();
    else if (sleepTimer.current) clearTimeout(sleepTimer.current);
    return () => {
      if (sleepTimer.current) clearTimeout(sleepTimer.current);
    };
  }, [running, armSleepTimer]);

  // Unmount: stop everything.
  useEffect(
    () => () => {
      reaction.current?.stop();
      clearLater();
    },
    [],
  );

  // ── Transforms ────────────────────────────────────────────────────────
  // Built ONCE per size (not every render). Re-creating Animated.add /
  // interpolate nodes on each render re-wires the native animation graph
  // while animations are running on it, which can crash the app natively.
  const still = reduced; // Reduce Motion: keep layers in place
  const tf = useMemo(() => {
    // Rotate/scale a full-canvas layer around a canvas point.
    const around = (p: { x: number; y: number }, inner: any[]) => [
      { translateX: (p.x - INO_W / 2) * s },
      { translateY: (p.y - INO_H / 2) * s },
      ...inner,
      { translateX: -(p.x - INO_W / 2) * s },
      { translateY: -(p.y - INO_H / 2) * s },
    ];
    const swayDeg = v.sway.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, 2, 0, -2, 0] });
    const bodyDeg = v.sway.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -0.8, 0, 0.8, 0] });
    const breathScale = v.breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.022] });
    const headLift = v.breath.interpolate({ inputRange: [0, 1], outputRange: [0, -1.6] });
    const droopDeg = v.droop.interpolate({ inputRange: [0, 1], outputRange: [0, 7] });
    const droopY = v.droop.interpolate({ inputRange: [0, 1], outputRange: [0, 4] });
    const headDeg = Animated.add(Animated.add(swayDeg, v.headRot), droopDeg);
    const headY = Animated.add(Animated.add(headLift, v.headY), droopY);
    const armDeg = Animated.add(v.armRot, v.sway.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 3, 0] }));
    const hatDeg = Animated.add(v.hatRot, v.sway.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, -1.2, 0, 1.2, 0] }));
    return {
      body: [
        { translateY: Animated.multiply(v.jump, s) },
        ...around(PIVOT.feet, [{ rotate: deg(bodyDeg) }, { scaleY: v.squash }, { scaleY: breathScale }]),
      ],
      arm: around(PIVOT.shoulderL, [{ rotate: deg(armDeg) }]),
      bowl: [{ translateY: Animated.multiply(v.bowlY, s) }],
      head: [{ translateY: Animated.multiply(headY, s) }, ...around(PIVOT.neck, [{ rotate: deg(headDeg) }])],
      eyes: [
        { translateX: Animated.multiply(v.lookX, s) },
        { translateY: Animated.multiply(v.lookY, s) },
        ...around(PIVOT.eyeLine, [{ scaleY: v.blink }]),
      ],
      mouth: [{ translateX: Animated.multiply(v.lookX, s * 0.5) }],
      hat: [{ translateY: Animated.multiply(v.hatY, s) }, ...around(PIVOT.hatBase, [{ rotate: deg(hatDeg) }])],
    };
  }, [s, v]);
  const layer = StyleSheet.absoluteFill;

  const handlePress = () => {
    onPress?.();
    if (mood.current === "sleeping" && state !== "sleeping") play("surprised", "Oh! I'm awake!");
    else play("happy", pick(tapMessages));
  };

  return (
    <View style={{ width: W, height: H }}>
      <Pressable
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel="Ino, your HAIN cooking buddy"
        accessibilityHint="Tap to say hi"
        hitSlop={8}
        style={{ width: W, height: H }}
      >
        {/* Whole character: hops + squash from the feet + gentle body sway */}
        <Animated.View
          style={[
            layer,
            {
              transform: still ? [] : tf.body,
            },
          ]}
        >
          <Animated.View style={[layer, { transform: still ? [] : tf.arm }]}>
            <InoWhiskArm size={H} />
          </Animated.View>
          <View style={layer}>
            <InoBody size={H} />
          </View>
          <Animated.View style={[layer, { transform: still ? [] : tf.bowl }]}>
            <InoBowlArm size={H} />
          </Animated.View>

          {/* Head (+ face + hat) turns around the neck */}
          <Animated.View
            style={[
              layer,
              {
                transform: still ? [] : tf.head,
              },
            ]}
          >
            <View style={layer}>
              <InoHead size={H} />
            </View>
            <Animated.View
              style={[
                layer,
                {
                  transform: tf.eyes,
                },
              ]}
            >
              <InoEyes size={H} shape={face.eyes} />
            </Animated.View>
            <Animated.View style={[layer, { transform: tf.mouth }]}>
              <InoMouth size={H} shape={face.mouth} />
            </Animated.View>
            <Animated.View
              style={[
                layer,
                {
                  transform: still ? [] : tf.hat,
                },
              ]}
            >
              <InoHat size={H} />
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Pressable>

      {/* Effects above the head (no touches) */}
      {!reduced && effect.kind && <Burst key={`burst-${effect.key}`} kind={effect.kind} w={W} h={H} />}
      {!reduced && asleep && running && <Zzz w={W} h={H} color={theme.isDark ? CREAM : GREEN} />}

      {/* Speech bubble under Ino; floats over the content, never blocks taps */}
      {bubble && <Bubble key={`bubble-${bubble.key}`} text={bubble.text} w={W} h={H} />}
    </View>
  );
});

/**
 * Public component: Ino inside an error guard. If anything in Ino ever
 * fails, Ino just disappears for a moment and quietly comes back (the
 * feed keeps working; ref calls are no-ops meanwhile).
 */
const InoMascot = forwardRef<InoMascotHandle, Props>(function SafeInoMascot(props, ref) {
  return (
    <SafeBoundary name="Ino" retryAfterMs={4000} maxRetries={2}>
      <InoMascotInner ref={ref} {...props} />
    </SafeBoundary>
  );
});

export default InoMascot;

/* ---------------------------------------------------------------------- */
/* Effects                                                                 */
/* ---------------------------------------------------------------------- */

function useOneShot(duration: number) {
  const p = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const a = Animated.timing(p, { toValue: 1, duration, easing: Easing.out(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [p, duration]);
  return p;
}

const CONFETTI = [ORANGE, GREEN, ORANGE_SOFT, SAGE, CREAM, ORANGE, "#749f87", ORANGE_SOFT, GREEN, SAGE, ORANGE, CREAM];

const Burst = memo(function Burst({ kind, w, h }: { kind: Exclude<Effect, null>; w: number; h: number }) {
  const p = useOneShot(kind === "confetti" ? 1300 : 1000);
  const cx = w * 0.47;
  const top = h * 0.12;
  const box = { position: "absolute" as const, left: 0, top: 0, width: w, height: h };

  if (kind === "confetti") {
    return (
      <View pointerEvents="none" style={box}>
        {CONFETTI.map((color, i) => {
          const a = (i / CONFETTI.length) * Math.PI * 2;
          const dist = h * (0.45 + (i % 3) * 0.12);
          const dx = Math.cos(a) * dist;
          const up = -Math.abs(Math.sin(a)) * dist * 0.9 - h * 0.15;
          return (
            <Animated.View
              key={i}
              style={{
                position: "absolute",
                left: cx - 2.5,
                top,
                width: i % 2 ? 5 : 7,
                height: i % 2 ? 7 : 4,
                borderRadius: 1.5,
                backgroundColor: color,
                opacity: p.interpolate({ inputRange: [0, 0.1, 0.75, 1], outputRange: [0, 1, 1, 0] }),
                transform: [
                  { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) },
                  { translateY: p.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, up, up + h * 0.55] }) },
                  { rotate: p.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${(i % 2 ? 1 : -1) * 420}deg`] }) },
                ],
              }}
            />
          );
        })}
      </View>
    );
  }

  if (kind === "hearts") {
    return (
      <View pointerEvents="none" style={box}>
        {[-1, 0, 1].map((d, i) => (
          <Animated.View
            key={i}
            style={{
              position: "absolute",
              left: cx - 7 + d * w * 0.28,
              top: top + 4,
              opacity: p.interpolate({ inputRange: [0, 0.15 + i * 0.1, 0.8, 1], outputRange: [0, 1, 1, 0] }),
              transform: [
                { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [0, -h * (0.45 + i * 0.08)] }) },
                { translateX: p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, d * 4 + 3, d * 2] }) },
                { scale: p.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.1, 0.9] }) },
              ],
            }}
          >
            <Ionicons name="heart" size={Math.max(11, h * 0.24)} color={i === 1 ? ORANGE : ORANGE_SOFT} />
          </Animated.View>
        ))}
      </View>
    );
  }

  if (kind === "bang") {
    return (
      <View pointerEvents="none" style={box}>
        <Animated.View
          style={{
            position: "absolute",
            left: w * 0.82,
            top: -h * 0.08,
            opacity: p.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 1, 0] }),
            transform: [{ scale: p.interpolate({ inputRange: [0, 0.2, 0.35, 1], outputRange: [0.3, 1.3, 1, 1] }) }],
          }}
        >
          <Text style={{ color: ORANGE, fontSize: Math.max(14, h * 0.34), fontFamily: "Montserrat_700Bold" }}>!</Text>
        </Animated.View>
      </View>
    );
  }

  // sparkles
  const spots = [
    { x: -0.42, y: 0.05, s: 0.9 },
    { x: 0.5, y: -0.02, s: 1 },
    { x: 0.36, y: 0.32, s: 0.7 },
    { x: -0.5, y: 0.4, s: 0.65 },
  ];
  return (
    <View pointerEvents="none" style={box}>
      {spots.map((sp, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            left: cx + sp.x * w - 6,
            top: top + sp.y * h,
            opacity: p.interpolate({
              inputRange: [0, 0.1 + i * 0.08, 0.5 + i * 0.08, 1],
              outputRange: [0, 1, 1, 0],
              extrapolate: "clamp",
            }),
            transform: [
              {
                scale: p.interpolate({
                  inputRange: [0, 0.1 + i * 0.08, 0.3 + i * 0.08, 1],
                  outputRange: [0.2, 1.2 * sp.s, sp.s, 0.6 * sp.s],
                  extrapolate: "clamp",
                }),
              },
              { rotate: p.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "45deg"] }) },
            ],
          }}
        >
          <Ionicons name="sparkles" size={Math.max(10, h * 0.22)} color={i % 2 ? ORANGE : ORANGE_SOFT} />
        </Animated.View>
      ))}
    </View>
  );
});

/** "z z Z" drifting up from a sleeping Ino. */
const Zzz = memo(function Zzz({ w, h, color }: { w: number; h: number; color: string }) {
  const p = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(p, { toValue: 1, duration: 2600, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [p]);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: w, height: h }}>
      {[0, 1, 2].map((i) => {
        // Staggered starts; every key stays inside 0…1 and in order
        // (i = 2 → 0.3, 0.4, 0.8, 0.95).
        const a = i * 0.15;
        const k = [a, a + 0.1, a + 0.5, a + 0.65];
        return (
          <Animated.View
            key={i}
            style={{
              position: "absolute",
              left: w * 0.78,
              top: h * 0.12,
              opacity: p.interpolate({ inputRange: k, outputRange: [0, 0.9, 0.9, 0], extrapolate: "clamp" }),
              transform: [
                { translateX: p.interpolate({ inputRange: [k[0], k[3]], outputRange: [0, w * 0.22], extrapolate: "clamp" }) },
                { translateY: p.interpolate({ inputRange: [k[0], k[3]], outputRange: [0, -h * 0.4], extrapolate: "clamp" }) },
              ],
            }}
          >
            <Text style={{ color, fontSize: Math.max(9, h * (0.16 + i * 0.04)), fontFamily: "Montserrat_700Bold" }}>z</Text>
          </Animated.View>
        );
      })}
    </View>
  );
});

/** Small green speech bubble under Ino. */
const Bubble = memo(function Bubble({ text, w, h }: { text: string; w: number; h: number }) {
  const p = useOneShot(220);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: h + 4,
        left: w / 2 - 110,
        width: 220,
        alignItems: "center",
        zIndex: 50,
        elevation: 50,
        opacity: p,
        transform: [
          { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
          { scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
        ],
      }}
    >
      <View style={{ width: 10, height: 10, backgroundColor: GREEN, transform: [{ rotate: "45deg" }], marginBottom: -5 }} />
      <View
        style={{
          backgroundColor: GREEN,
          borderRadius: 14,
          paddingHorizontal: 12,
          paddingVertical: 7,
          maxWidth: 220,
          shadowColor: "#000",
          shadowOpacity: 0.15,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 3 },
        }}
      >
        <Text className="font-montserrat-semibold" style={{ color: "#fff", fontSize: 13, textAlign: "center" }}>
          {text}
        </Text>
      </View>
    </Animated.View>
  );
});
