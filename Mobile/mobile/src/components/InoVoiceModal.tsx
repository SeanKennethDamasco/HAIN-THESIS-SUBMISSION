import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  Modal,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import InoText from "./InoText";
import { plainInoText } from "../utils/inoText";
import { LinearGradient } from "expo-linear-gradient";
import { BlurTargetView, BlurView } from "expo-blur";
import Svg, { Defs, LinearGradient as SvgLinearGradient, Path, Stop } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AudioModule,
  RecordingPresets,
  createAudioPlayer,
  setAudioModeAsync,
  requestRecordingPermissionsAsync,
  IOSOutputFormat,
  AudioQuality,
} from "expo-audio";
import type { AudioPlayer, AudioRecorder, AudioStatus, RecordingOptions } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import ApiClient from "../api/client";
import * as Haptics from "expo-haptics";
import * as Speech from "expo-speech";
import { stripEmojiForSpeech } from "../utils/validation";
import { useAuthStore } from "../store/authStore";
import type { InoRecipe } from "../screens/AI/InoAssistantScreen";
import { openPlans } from "../utils/planUpsell";
import { authApi } from "../api/authApi";
import AiDisclaimer from "./AiDisclaimer";

const { width: W } = Dimensions.get("window");
const ORB_SIZE = Math.round(Math.min(W * 0.58, 250));
const MIC_SIZE = 76;

type VoiceState = "idle" | "listening" | "processing" | "speaking";

// Force MPEG4/AAC on both platforms — Scribe only accepts m4a/mp3/wav/webm, NOT 3gpp
const RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: ".m4a",
  numberOfChannels: 1,
  // Live input level for the voice waveform.
  isMeteringEnabled: true,
  android: {
    ...RecordingPresets.HIGH_QUALITY.android,
    outputFormat: "mpeg4",
    audioEncoder: "aac",
  },
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.HIGH,
  },
  web: { mimeType: "audio/webm", bitsPerSecond: 128000 },
};

// ─── Hands-free conversation (like a voice call) ─────────────────────────────
// Listening starts by itself, a pause in speech sends the turn, Ino answers
// out loud, then it listens again. Silence for IDLE_TIMEOUT_MS ends the call.
const CALIBRATE_MS = 400;        // learn the room's noise level first
const MIN_SPEECH_MS = 350;       // this much voice counts as speaking (not a cough)
const END_OF_TURN_SILENCE_MS = 1200; // pause after speaking → send
const IDLE_TIMEOUT_MS = 20000;   // nothing said → Ino says goodbye
const MAX_TURN_MS = 60000;       // a very long turn is sent anyway

// "Steady sound" = the level stayed within this many dB for this long.
const STEADY_WINDOW = 22;        // samples × 60 ms ≈ 1.3 s
const STEADY_RANGE_DB = 4;

// Phones report the mic level differently: iOS/Android usually in dB
// (-160…0), some builds as a 0…1 volume, some as a raw 0…32767 amplitude.
// The first non-zero reading decides which, and everything becomes dB.
type MeterScale = "db" | "linear" | "raw";
function meterToDb(raw: unknown, state: { scale: MeterScale | null }): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return -160;
  if (!state.scale && raw !== 0) state.scale = raw < 0 ? "db" : raw <= 1 ? "linear" : "raw";
  switch (state.scale) {
    case "linear":
      return 20 * Math.log10(Math.max(raw, 1e-5));
    case "raw":
      return 20 * Math.log10(Math.max(raw / 32767, 1e-5));
    case "db":
      return raw;
    default:
      return -160; // only zeros so far: nothing to go on yet
  }
}

// Did the user speak Filipino recently? Then the goodbye is in Filipino too.
const TAGALOG_HINT = /\b(ang|ng|mga|ko|mo|po|ba|ano|anong|paano|ulam|luto|lutuin|kain|salamat|pwede|ako|ikaw|naman|lang|sige)\b/i;
const goodbyeLine = (recentText: string, name: string) =>
  TAGALOG_HINT.test(recentText)
    ? `Mukhang wala ka nang tanong${name ? `, ${name}` : ""}. Sige, bye muna! Tawagin mo lang ako ulit kung kailangan mo ng tulong sa kusina.`
    : `I didn't hear anything${name ? `, ${name}` : ""}, so I'll let you go. Bye for now! Just call me if you need help in the kitchen.`;

// ─── Glass orb ────────────────────────────────────────────────────────────────
// A glossy bubble that reacts to the conversation: breathes when idle, pulses
// while listening, swirls while thinking and bounces while Ino speaks.
const GlassOrb: React.FC<{ state: VoiceState }> = ({ state }) => {
  const scale = useRef(new Animated.Value(1)).current;
  const swirl = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0.5)).current;
  const float = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    scale.stopAnimation();
    glow.stopAnimation();
    const timing = (v: Animated.Value, toValue: number, duration: number) =>
      Animated.timing(v, { toValue, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true });

    const cfg = {
      idle: { lo: 0.97, hi: 1.02, ms: 2200, glo: 0.35, ghi: 0.55 },
      listening: { lo: 0.95, hi: 1.08, ms: 520, glo: 0.5, ghi: 0.95 },
      processing: { lo: 0.98, hi: 1.01, ms: 900, glo: 0.45, ghi: 0.7 },
      speaking: { lo: 0.96, hi: 1.06, ms: 300, glo: 0.55, ghi: 0.9 },
    }[state];

    const pulse = Animated.loop(
      Animated.parallel([
        Animated.sequence([timing(scale, cfg.hi, cfg.ms), timing(scale, cfg.lo, cfg.ms)]),
        Animated.sequence([timing(glow, cfg.ghi, cfg.ms), timing(glow, cfg.glo, cfg.ms)]),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [state, scale, glow]);

  useEffect(() => {
    const spin = Animated.loop(
      Animated.timing(swirl, {
        toValue: 1,
        duration: state === "processing" ? 2600 : 9000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    swirl.setValue(0);
    spin.start();
    return () => spin.stop();
  }, [state, swirl]);

  useEffect(() => {
    const bob = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    bob.start();
    return () => bob.stop();
  }, [float]);

  const rotate = swirl.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const rotateBack = swirl.interpolate({ inputRange: [0, 1], outputRange: ["360deg", "0deg"] });
  const translateY = float.interpolate({ inputRange: [0, 1], outputRange: [-6, 6] });

  return (
    <Animated.View style={{ width: ORB_SIZE * 1.3, height: ORB_SIZE * 1.3, alignItems: "center", justifyContent: "center", transform: [{ translateY }] }}>
      {/* Soft halo */}
      <Animated.View
        style={{
          position: "absolute",
          width: ORB_SIZE * 1.25, height: ORB_SIZE * 1.25, borderRadius: ORB_SIZE,
          backgroundColor: "#5fd3a0",
          opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.04, 0.18] }),
          transform: [{ scale }],
        }}
      />
      <Animated.View
        style={{
          width: ORB_SIZE, height: ORB_SIZE, borderRadius: ORB_SIZE / 2,
          overflow: "hidden",
          borderWidth: 1.5, borderColor: "rgba(255,255,255,0.45)",
          transform: [{ scale }],
          shadowColor: "#7ff0c0", shadowOpacity: 0.45, shadowRadius: 40, shadowOffset: { width: 0, height: 0 },
          elevation: 12,
        }}
      >
        {/* Body */}
        <LinearGradient
          colors={["rgba(214,255,236,0.95)", "rgba(110,205,165,0.75)", "rgba(28,98,72,0.9)"]}
          start={{ x: 0.15, y: 0.05 }}
          end={{ x: 0.85, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* Iridescent swirl */}
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: 0.55, transform: [{ rotate }, { scale: 1.4 }] }]}>
          <LinearGradient
            colors={["transparent", "rgba(255,236,170,0.75)", "rgba(150,230,255,0.7)", "rgba(206,180,255,0.6)", "transparent"]}
            locations={[0.15, 0.38, 0.52, 0.66, 0.85]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: 0.35, transform: [{ rotate: rotateBack }, { scale: 1.3 }] }]}>
          <LinearGradient
            colors={["transparent", "rgba(120,255,200,0.8)", "transparent"]}
            start={{ x: 1, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
        {/* Depth at the bottom edge */}
        <LinearGradient
          colors={["transparent", "rgba(6,40,28,0.45)"]}
          start={{ x: 0.5, y: 0.45 }}
          end={{ x: 0.5, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {/* Glossy highlights */}
        <LinearGradient
          colors={["rgba(255,255,255,0.9)", "rgba(255,255,255,0)"]}
          start={{ x: 0.3, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={{
            position: "absolute", top: ORB_SIZE * 0.06, left: ORB_SIZE * 0.16,
            width: ORB_SIZE * 0.52, height: ORB_SIZE * 0.3, borderRadius: ORB_SIZE,
            transform: [{ rotate: "-18deg" }],
          }}
        />
        <View
          style={{
            position: "absolute", bottom: ORB_SIZE * 0.12, right: ORB_SIZE * 0.2,
            width: ORB_SIZE * 0.14, height: ORB_SIZE * 0.06, borderRadius: ORB_SIZE,
            backgroundColor: "rgba(255,255,255,0.35)", transform: [{ rotate: "-30deg" }],
          }}
        />
        {/* Ino inside the bubble */}
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          <Image
            source={require("../../assets/images/ino.png")}
            style={{ width: ORB_SIZE * 0.34, height: ORB_SIZE * 0.34, opacity: 0.95 }}
            contentFit="contain"
          />
        </View>
      </Animated.View>
    </Animated.View>
  );
};

// ─── Mic button with ripple rings ────────────────────────────────────────────
const Ripple: React.FC<{ active: boolean; delay: number }> = ({ active, delay }) => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) {
      v.stopAnimation();
      Animated.timing(v, { toValue: 0, duration: 200, useNativeDriver: true }).start();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, delay, v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        width: MIC_SIZE, height: MIC_SIZE, borderRadius: MIC_SIZE / 2,
        borderWidth: 1.5, borderColor: "rgba(170,255,215,0.7)",
        opacity: v.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.8, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.1] }) }],
      }}
    />
  );
};

// ─── Voice waveform ──────────────────────────────────────────────────────────
const BARS = 36;

// Smooth, wavy glowing outlines around Ino's orb (like a sound blob). Each
// ring is a closed curve whose radius ripples with a few travelling sine
// waves; the ripple grows with your voice.
const BLOB_BASE = ORB_SIZE / 2 + 12;
const BLOB_BOX = Math.round((BLOB_BASE + 46) * 2);
const BLOB_POINTS = 96;
const BLOB_LAYERS = [
  // frequencies, speeds, phase offset, stroke, opacity, radius offset
  { k: [3, 5, 7], s: [0.9, -1.3, 1.7], p: 0, w: 2, o: 0.95, r: 0 },
  { k: [2, 4, 6], s: [-0.7, 1.1, -1.9], p: 1.3, w: 1.4, o: 0.6, r: 5 },
  { k: [4, 6, 9], s: [1.2, -0.8, 1.4], p: 2.6, w: 1.1, o: 0.45, r: -4 },
  { k: [3, 7, 8], s: [-1.0, 1.5, -1.2], p: 4.1, w: 0.9, o: 0.32, r: 9 },
];

function blobPath(time: number, amp: number, layer: (typeof BLOB_LAYERS)[number]) {
  const c = BLOB_BOX / 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < BLOB_POINTS; i++) {
    const a = (i / BLOB_POINTS) * Math.PI * 2;
    const wave =
      Math.sin(layer.k[0] * a + time * layer.s[0] + layer.p) * 0.55 +
      Math.sin(layer.k[1] * a + time * layer.s[1] + layer.p * 1.7) * 0.3 +
      Math.sin(layer.k[2] * a + time * layer.s[2] + layer.p * 0.6) * 0.15;
    const r = BLOB_BASE + layer.r + wave * amp;
    pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r]);
  }
  // Smooth closed curve through the points (quadratic curves via midpoints).
  const mid = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const start = mid(pts[BLOB_POINTS - 1], pts[0]);
  let d = `M${start[0].toFixed(1)},${start[1].toFixed(1)}`;
  for (let i = 0; i < BLOB_POINTS; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % BLOB_POINTS]);
    d += ` Q${p[0].toFixed(1)},${p[1].toFixed(1)} ${m[0].toFixed(1)},${m[1].toFixed(1)}`;
  }
  return d + " Z";
}

const VoiceBlob: React.FC<{ level: number; state: VoiceState }> = ({ level, state }) => {
  const levelRef = useRef(level);
  levelRef.current = level;
  const stateRef = useRef(state);
  stateRef.current = state;
  const [frame, setFrame] = useState({ t: 0, amp: 3 });

  useEffect(() => {
    let raf = 0;
    let last = Date.now();
    let t = 0;
    let amp = 3;
    let skip = false;
    const tick = () => {
      const now = Date.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const st = stateRef.current;
      const lv = levelRef.current;
      // How wavy + how fast, per state; voice level adds on top.
      const target =
        st === "listening" ? 3 + lv * 30 : st === "speaking" ? 5 + lv * 20 : st === "processing" ? 6 : 3;
      const speed = st === "processing" ? 2.2 : st === "idle" ? 0.6 : 1.2 + lv * 1.6;
      amp += (target - amp) * Math.min(1, dt * 9);
      t += dt * speed;
      skip = !skip; // ~30 fps is plenty and keeps it light
      if (!skip) setFrame({ t, amp });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <View pointerEvents="none" style={{ position: "absolute", width: BLOB_BOX, height: BLOB_BOX }}>
      <Svg width={BLOB_BOX} height={BLOB_BOX}>
        <Defs>
          <SvgLinearGradient id="blobStroke" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#d9fff0" />
            <Stop offset="0.45" stopColor="#7be0b0" />
            <Stop offset="1" stopColor="#b5f5ff" />
          </SvgLinearGradient>
        </Defs>
        {/* Soft glow behind the main ring */}
        <Path d={blobPath(frame.t, frame.amp, BLOB_LAYERS[0])} stroke="#7be0b0" strokeOpacity={0.18} strokeWidth={10} fill="none" />
        {BLOB_LAYERS.map((layer, i) => (
          <Path
            key={i}
            d={blobPath(frame.t, frame.amp, layer)}
            stroke="url(#blobStroke)"
            strokeOpacity={layer.o}
            strokeWidth={layer.w}
            fill="none"
          />
        ))}
      </Svg>
    </View>
  );
};

// ─── Props ────────────────────────────────────────────────────────────────────
interface Props {
  visible: boolean;
  onClose: () => void;
  recipeName?: string;
  currentStep?: number;
  totalSteps?: number;
  instructions?: string[];
  matchedIngredients?: string[];
  missingIngredients?: string[];
  servings?: number;
  history?: { role: string; text: string }[];
  /** Called after each spoken exchange so the chat (and Ino's memory) keeps it. */
  onExchange?: (userText: string, reply: string, recipes?: InoRecipe[], fromKnowledge?: boolean) => void;
}

// ─── Main Component ───────────────────────────────────────────────────────────
const InoVoiceModal: React.FC<Props> = ({
  visible,
  onClose,
  recipeName,
  currentStep = 0,
  totalSteps = 0,
  instructions = [],
  matchedIngredients = [],
  missingIngredients = [],
  servings = 4,
  history = [],
  onExchange,
}) => {
  const insets = useSafeAreaInsets();

  const [voiceState,  setVoiceState]  = useState<VoiceState>("idle");
  const [statusText,  setStatusText]  = useState("Tap the orb to speak");
  const [transcript,  setTranscript]  = useState("");
  const [lastReply,   setLastReply]   = useState("");
  // Freemium's daily Ino prompts are used up: an alert inside this screen
  // (a separate popup can't show over the voice screen on iOS).
  const [limitAlert, setLimitAlert] = useState<string | null>(null);
  const lastLimitRef = useRef(false);
  // The voice screen behind the limit alert, blurred (Android needs a target).
  const blurTargetRef = useRef<View>(null);
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  // Current loudness (0–1) — the orb swells a little with your voice.
  const levelAnim = useRef(new Animated.Value(0)).current;

  const firstName = useAuthStore((s) => s.user?.first_name?.trim() || s.user?.username || "");
  const recordingRef = useRef<AudioRecorder | null>(null);
  const soundRef     = useRef<AudioPlayer | null>(null);

  // Hands-free loop state (refs, so timers and audio callbacks see the latest).
  const conversationRef = useRef(false);   // keep listening after each reply
  const endingRef = useRef(false);          // Ino is saying goodbye
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const freshVad = () => ({ startedAt: Date.now(), smooth: null as number | null, floor: null as number | null, peak: -100, voiceSince: 0, silentSince: 0, heard: false, done: false, meterSeen: false, loggedAt: 0, scale: null as MeterScale | null, recent: [] as number[] });
  const vadRef = useRef(freshVad());
  const startRecordingRef = useRef<() => void>(() => {});
  const stopRecordingRef = useRef<() => void>(() => {});
  const sayGoodbyeRef = useRef<() => void>(() => {});
  const handleCloseRef = useRef<() => void>(() => {});

  // ── Waveform: real mic level while listening, a speaking rhythm while
  // Ino talks, flat otherwise.
  useEffect(() => {
    let smooth = 0;
    let t = 0;
    const push = (value: number) => {
      smooth = smooth * 0.45 + value * 0.55;
      setLevels((prev) => [...prev.slice(1), smooth]);
      Animated.timing(levelAnim, { toValue: smooth, duration: 60, useNativeDriver: true }).start();
    };

    if (voiceState === "listening") {
      const id = setInterval(() => {
        const status = recordingRef.current?.getStatus?.();
        const db = meterToDb(status?.metering, vadRef.current);
        // ~-55 dB (room) … -5 dB (loud voice) → 0 … 1, curved so speech pops.
        const norm = Math.max(0, Math.min(1, (db + 55) / 50));
        push(Math.pow(norm, 1.35));

        // Voice activity: when did they start / stop talking? Measured
        // against the user's OWN voice, not a fixed level — phone mics turn
        // the gain up when it's quiet (Android especially), so after they
        // stop, the room can sound almost as loud as speech did.
        const vad = vadRef.current;
        if (vad.done || !recordingRef.current) return;
        const now = Date.now();
        const elapsed = now - vad.startedAt;
        const valid = db > -159;
        if (valid) vad.meterSeen = true;
        const level = valid ? db : -100;
        // Smoothed (~150 ms) so the gaps between words don't count as silence.
        vad.smooth = vad.smooth === null ? level : vad.smooth * 0.6 + level * 0.4;
        const lvl = vad.smooth;

        if (elapsed < CALIBRATE_MS) {
          vad.floor = vad.floor === null ? lvl : Math.min(vad.floor, lvl);
          return;
        }
        // This phone reports no mic level: can't hear pauses, so the user taps.
        if (!vad.meterSeen) {
          if (elapsed > 1500) {
            vad.done = true;
            setStatusText("Tap the mic when you're done");
          }
          return;
        }
        if (vad.floor === null) vad.floor = lvl;
        if (!vad.heard && lvl < vad.floor + 3) vad.floor = vad.floor * 0.97 + lvl * 0.03; // follow the room

        if (__DEV__ && now - vad.loggedAt > 700) {
          vad.loggedAt = now;
          console.log(`[VAD] raw ${String(status?.metering)} (${vad.scale}) · level ${lvl.toFixed(1)} dB · floor ${vad.floor.toFixed(1)} · peak ${vad.peak.toFixed(1)} · heard ${vad.heard}`);
        }

        if (!vad.heard) {
          // Started talking: clearly above the room for a moment.
          if (lvl > vad.floor + 8) {
            if (!vad.voiceSince) vad.voiceSince = now;
            if (now - vad.voiceSince >= MIN_SPEECH_MS) {
              vad.heard = true;
              vad.peak = lvl;
            }
          } else {
            vad.voiceSince = 0;
          }
          if (!vad.heard && elapsed >= IDLE_TIMEOUT_MS) {
            vad.done = true;
            sayGoodbyeRef.current();
          }
          return;
        }

        // Talking: remember how loud they are, and send once it has been
        // clearly quieter than their voice for a moment — or once the sound
        // has gone flat. Speech rises and falls all the time; a quiet room,
        // a fan or a mic that boosted the background stays nearly level.
        vad.peak = Math.max(vad.peak, lvl);
        vad.recent.push(lvl);
        if (vad.recent.length > STEADY_WINDOW) vad.recent.shift();
        const steady =
          vad.recent.length === STEADY_WINDOW &&
          Math.max(...vad.recent) - Math.min(...vad.recent) < STEADY_RANGE_DB;
        if (steady) {
          vad.done = true;
          stopRecordingRef.current();
          return;
        }
        const quiet = lvl < Math.max(vad.floor + 5, vad.peak - 16);
        if (quiet) {
          if (!vad.silentSince) vad.silentSince = now;
          if (now - vad.silentSince >= END_OF_TURN_SILENCE_MS) {
            vad.done = true;
            stopRecordingRef.current();
          }
        } else {
          vad.silentSince = 0;
        }
        if (elapsed >= MAX_TURN_MS) {
          vad.done = true;
          stopRecordingRef.current();
        }
      }, 60);
      return () => clearInterval(id);
    }

    if (voiceState === "speaking") {
      const id = setInterval(() => {
        t += 0.35;
        const syllable = 0.35 + 0.3 * Math.abs(Math.sin(t)) + 0.25 * Math.random();
        push(Math.min(1, syllable));
      }, 70);
      return () => clearInterval(id);
    }

    // Settle back to flat.
    setLevels(Array(BARS).fill(0));
    Animated.timing(levelAnim, { toValue: 0, duration: 200, useNativeDriver: true }).start();
  }, [voiceState, levelAnim]);

  // Prompts left today for Freemium (null = unlimited or unknown).
  const promptsLeftToday = async (): Promise<number | null> => {
    try {
      const { limits, usage } = await authApi.getLimits();
      const cap = limits.cooking_assistant_per_day;
      if (typeof cap !== "number") return null;
      return Math.max(0, cap - (usage.cooking_assistant_today ?? 0));
    } catch {
      return null; // can't tell — let the server decide
    }
  };

  const showLimitAlert = (message?: string) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    lastLimitRef.current = true;
    setLimitAlert(
      (message || "You've used today's 5 Ino prompts.").replace(/\s*Upgrade[^.]*\.?\s*$/, "") +
        " Upgrade to HAIN Basic to keep talking with Ino today.",
    );
  };

  // ── Set audio mode for playback on open ──────────────────────────────────
  useEffect(() => {
    if (visible) {
      // Opening voice mode starts the conversation — no tap needed — unless
      // today's prompts are already used up (then say so before listening).
      conversationRef.current = true;
      endingRef.current = false;
      let cancelled = false;
      const t = setTimeout(async () => {
        const left = await promptsLeftToday();
        if (cancelled) return;
        if (left === 0) {
          conversationRef.current = false;
          showLimitAlert();
          return;
        }
        startRecordingRef.current();
      }, 450);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }
    conversationRef.current = false;
    stopAll();
    setTranscript("");
    setLastReply("");
    setLimitAlert(null);
    lastLimitRef.current = false;
  }, [visible]); // eslint-disable-line

  const stopAll = useCallback(async () => {
    Speech.stop();
    if (soundRef.current) {
      try { soundRef.current.pause(); soundRef.current.remove(); } catch {}
      soundRef.current = null;
    }
    if (recordingRef.current) {
      try {
        await recordingRef.current.stop();
        // @ts-expect-error expo-audio's SharedObject.release() isn't resolved by TS in this workspace
        recordingRef.current.release();
      } catch {}
      recordingRef.current = null;
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    setVoiceState("idle");
    setStatusText("Tap the orb to speak");
    // The last exchange stays on screen — stopping Ino early shouldn't hide
    // what was said. It's cleared when the user starts speaking again.
  }, []); // eslint-disable-line

  // ── Play TTS for bot reply ────────────────────────────────────────────────
  const playReply = useCallback(async (text: string) => {
    setVoiceState("speaking");
    setStatusText("Ino is speaking…");
    try {
      // Unload any previous sound
      if (soundRef.current) {
        try { soundRef.current.remove(); } catch {}
        soundRef.current = null;
      }

      // Reset to playback mode
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      });

      // Speak the words only, never the "**" around a dish name.
      const res = await ApiClient.post<{ audio: string }>("/ino/speak", { text: plainInoText(text) });
      const base64 = res.data.audio;
      if (!base64) throw new Error("Empty audio");

      const uri = `${FileSystem.cacheDirectory}ino_voice_${Date.now()}.mp3`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: "base64" });

      const player = createAudioPlayer({ uri });
      player.volume = 1.0;
      // @ts-expect-error expo-audio's EventEmitter.addListener() isn't resolved by TS in this workspace
      player.addListener("playbackStatusUpdate", (status: AudioStatus) => {
        if (status.isLoaded && status.didJustFinish) afterIno();
      });
      player.play();
      soundRef.current = player;
    } catch (e) {
      console.error("[Voice] playReply error:", e);
      // Device voice as a fallback; the conversation goes on when it's done.
      Speech.speak(stripEmojiForSpeech(plainInoText(text)), {
        language: "en-US",
        pitch: 1.05,
        rate: 0.92,
        onDone: afterIno,
        onStopped: () => {},
        onError: afterIno,
      });
    }
  }, []); // eslint-disable-line

  // Ino finished talking: listen again (hands-free), or end after goodbye.
  const afterIno = useCallback(() => {
    if (endingRef.current) {
      endingRef.current = false;
      handleCloseRef.current();
      return;
    }
    setVoiceState("idle");
    setStatusText("Tap the orb to speak");
    if (conversationRef.current && visibleRef.current) {
      // A short beat so the end of Ino's voice isn't recorded.
      setTimeout(() => {
        if (conversationRef.current && visibleRef.current && !recordingRef.current) startRecordingRef.current();
      }, 300);
    }
  }, []);

  // ── Send transcript to Mistral RAG chat ───────────────────────────────────
  const sendToChat = useCallback(async (text: string) => {
    setVoiceState("processing");
    setStatusText("Thinking…");
    try {
      const ingredientDetails = matchedIngredients.join(", ");
      const res = await ApiClient.post<{ reply: string; recipes?: InoRecipe[]; fromKnowledge?: boolean }>("/ino/chat", {
        message: text,
        history: history.slice(-20),
        context: {
          recipeName,
          currentStep,
          totalSteps: instructions.length || totalSteps,
          stepText: instructions[currentStep] ?? "",
          ingredients: ingredientDetails,
          haveIngredients: matchedIngredients,
          needIngredients: missingIngredients,
          servings,
        },
      });
      const reply = res.data.reply || "Sorry, I couldn't get a response.";
      setLastReply(reply);
      if (res.data.reply) onExchange?.(text, reply, res.data.recipes ?? [], !!res.data.fromKnowledge);
      await playReply(reply);
    } catch (err: any) {
      if (err?.response?.data?.limit_reached) {
        // Out of prompts for today: stop listening and tell them, right here.
        conversationRef.current = false;
        setVoiceState("idle");
        showLimitAlert(err.response.data.error);
        return;
      }
      setVoiceState("idle");
      setStatusText("Something went wrong. Try again.");
      // Keep the conversation going after a hiccup.
      if (conversationRef.current && visibleRef.current) setTimeout(() => startRecordingRef.current(), 1200);
    }
  }, [recipeName, currentStep, totalSteps, instructions, matchedIngredients, missingIngredients, servings, history, playReply, onExchange]); // eslint-disable-line

  // ── Start recording ───────────────────────────────────────────────────────
  const startRecording = useCallback(async () => {
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        setStatusText("Microphone permission denied");
        conversationRef.current = false;
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false });
      const recording = new AudioModule.AudioRecorder(RECORDING_OPTIONS);
      await recording.prepareToRecordAsync();
      recording.record();
      recordingRef.current = recording;
      vadRef.current = freshVad();
      setVoiceState("listening");
      setStatusText("Listening…");
      // New turn: Ino's last reply stays on screen (the previous speaker)
      // until the user's new words come back from transcription.
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (err) {
      setStatusText("Could not start recording");
      conversationRef.current = false;
      console.error("[Voice] startRecording error:", err);
    }
  }, []);
  startRecordingRef.current = () => { if (visibleRef.current && !recordingRef.current) startRecording(); };

  // ── Stop recording and transcribe ─────────────────────────────────────────
  const stopRecording = useCallback(async () => {
    if (!recordingRef.current) return;
    try {
      setVoiceState("processing");
      setStatusText("Transcribing…");

      await recordingRef.current.stop();
      await setAudioModeAsync({ allowsRecording: false });

      const uri = recordingRef.current.uri;
      // @ts-expect-error expo-audio's SharedObject.release() isn't resolved by TS in this workspace
      recordingRef.current.release();
      recordingRef.current = null;
      if (!uri) throw new Error("No recording URI");

      const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const mimeType = "audio/m4a";

      const res = await ApiClient.post<{ text: string }>("/ino/transcribe", { audio: base64, mimeType });
      const text = res.data.text?.trim();

      if (!text) {
        setVoiceState("idle");
        setStatusText("Didn't catch that. Tap to try again.");
        if (conversationRef.current && visibleRef.current) setTimeout(() => startRecordingRef.current(), 400);
        return;
      }

      setTranscript(text);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await sendToChat(text);
    } catch (err) {
      console.error("[Voice] stopRecording error:", err);
      setVoiceState("idle");
      setStatusText("Error. Tap to try again.");
    }
  }, [sendToChat]);
  stopRecordingRef.current = () => { stopRecording(); };

  // 20 s without a word: Ino says goodbye, then voice mode closes.
  const sayGoodbye = useCallback(async () => {
    conversationRef.current = false;
    const recorder = recordingRef.current;
    recordingRef.current = null;
    if (recorder) {
      try {
        await recorder.stop();
        // @ts-expect-error expo-audio's SharedObject.release() isn't resolved by TS in this workspace
        recorder.release();
      } catch {}
    }
    const recent = [transcript, ...history.slice(-6).filter((m) => m.role === "user").map((m) => m.text)].join(" ");
    const line = goodbyeLine(recent, firstName);
    endingRef.current = true;
    setTranscript("");
    setLastReply(line);
    await playReply(line);
  }, [history, transcript, playReply, firstName]); // eslint-disable-line
  sayGoodbyeRef.current = () => { sayGoodbye(); };

  // ── Orb tap handler ───────────────────────────────────────────────────────
  // Tap: send now (listening), interrupt Ino and talk (speaking), or
  // (re)start the conversation (idle). Taps while thinking are ignored.
  const handleOrbPress = useCallback(() => {
    if (voiceState === "listening") {
      vadRef.current.done = true;
      stopRecording();
    } else if (voiceState === "idle") {
      if (limitAlert !== null || lastLimitRef.current) {
        showLimitAlert();
        return;
      }
      conversationRef.current = true;
      endingRef.current = false;
      startRecording();
    } else if (voiceState === "speaking") {
      if (soundRef.current) {
        try { soundRef.current.pause(); soundRef.current.remove(); } catch {}
        soundRef.current = null;
      }
      Speech.stop();
      if (endingRef.current) {
        afterIno();
        return;
      }
      conversationRef.current = true;
      setVoiceState("idle");
      startRecording();
    }
  }, [voiceState, startRecording, stopRecording, afterIno, limitAlert]); // eslint-disable-line

  const handleClose = useCallback(async () => {
    conversationRef.current = false;
    endingRef.current = false;
    await stopAll();
    setTranscript("");
    setLastReply("");
    onClose();
  }, [stopAll, onClose]);
  handleCloseRef.current = () => { handleClose(); };


  const busy = voiceState === "listening" || voiceState === "speaking";
  // The text shows the last thing said, and who said it: while the user's
  // words are being processed, theirs; otherwise Ino's latest reply (also
  // while listening, so the conversation reads like a call transcript).
  const userSpokeLast = voiceState === "processing" && !!transcript;
  const speaker: "You" | "Ino" | null = userSpokeLast ? "You" : lastReply ? "Ino" : null;
  const headline = userSpokeLast ? transcript : lastReply || null;
  // While Ino answers, the user's question stays small above her reply.
  const showExchange = speaker === "Ino" && voiceState === "speaking" && !!transcript;

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      <StatusBar barStyle="light-content" backgroundColor="#0c241a" />
      <BlurTargetView ref={blurTargetRef} style={{ flex: 1 }}>
      <LinearGradient
        colors={["#0c241a", "#14402e", "#0d2a1f", "#07140e"]}
        locations={[0, 0.35, 0.7, 1]}
        style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 18 }}
      >
        {/* ── Close pill ── */}
        <View style={{ alignItems: "center" }}>
          <TouchableOpacity onPress={handleClose} activeOpacity={0.8} style={styles.closePill} accessibilityLabel="Close voice mode">
            <Ionicons name="close" size={16} color="#fff" />
            <Text style={styles.closePillText}>Close</Text>
          </TouchableOpacity>
          {recipeName ? (
            <Text style={styles.contextText} numberOfLines={1}>
              {recipeName} · Step {currentStep + 1}
              {totalSteps ? ` of ${totalSteps}` : ""}
            </Text>
          ) : null}
        </View>

        {/* ── Status ── */}
        <Text style={styles.statusText}>
          {voiceState === "listening" && statusText === "Tap the mic when you're done" ? statusText : STATUS_LABEL[voiceState]}
        </Text>

        {/* ── Orb ── */}
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          {/* Voice waveform around the orb */}
          <VoiceBlob level={levels[levels.length - 1] ?? 0} state={voiceState} />
          <TouchableOpacity onPress={handleOrbPress} activeOpacity={0.95} accessibilityLabel={STATUS_LABEL[voiceState]}>
            <Animated.View
              style={{ transform: [{ scale: levelAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }}
            >
              <GlassOrb state={voiceState} />
            </Animated.View>
          </TouchableOpacity>
        </View>


        {/* ── What was said ── */}
        <View style={{ paddingHorizontal: 30, minHeight: 120, justifyContent: "flex-start" }}>
          {headline ? (
            <>
              {showExchange && (
                <Text style={styles.youSaid} numberOfLines={2}>You: “{transcript}”</Text>
              )}
              {speaker && <Text style={styles.speakerLabel}>{speaker.toUpperCase()}</Text>}
              {speaker === "You" ? (
                <Text style={[styles.headline, styles.headlineUser]} numberOfLines={8}>
                  {`“${headline}”`}
                </Text>
              ) : (
                <InoText text={headline} style={styles.headline} numberOfLines={8} />
              )}
            </>
          ) : (
            <Text style={styles.headline}>
              {firstName ? `Hi ${firstName}, ` : "Hi, "}
              <Text style={styles.headlineFaded}>
                {recipeName ? `ask me anything about ${recipeName}.` : "ask me anything about cooking."}
              </Text>
            </Text>
          )}
          {!!statusText && voiceState === "idle" && /wrong|denied|catch|Error|Could not/.test(statusText) && (
            <Text style={styles.errorText}>{statusText}</Text>
          )}
        </View>

        {/* ── Controls ── */}
        <View style={styles.controls}>
          <TouchableOpacity
            onPress={() => { Haptics.selectionAsync(); conversationRef.current = false; endingRef.current = false; stopAll(); }}
            disabled={!busy}
            activeOpacity={0.8}
            accessibilityLabel={voiceState === "speaking" ? "Stop Ino" : "Cancel"}
            style={[styles.sideBtn, !busy && { opacity: 0.35 }]}
          >
            <Ionicons name={voiceState === "speaking" ? "stop" : "pause"} size={20} color="#fff" />
          </TouchableOpacity>

          <View style={{ width: MIC_SIZE * 2, height: MIC_SIZE * 2, alignItems: "center", justifyContent: "center" }}>
            <View style={[styles.micHalo, { width: MIC_SIZE * 1.75, height: MIC_SIZE * 1.75, borderRadius: MIC_SIZE }]} />
            <View style={[styles.micHalo, { width: MIC_SIZE * 1.38, height: MIC_SIZE * 1.38, borderRadius: MIC_SIZE }]} />
            <Ripple active={voiceState === "listening"} delay={0} />
            <Ripple active={voiceState === "listening"} delay={800} />
            <TouchableOpacity
              onPress={handleOrbPress}
              disabled={voiceState === "processing"}
              activeOpacity={0.85}
              accessibilityLabel={voiceState === "listening" ? "Stop and send" : "Talk to Ino"}
            >
              <LinearGradient
                colors={voiceState === "listening" ? ["#ff7a59", "#e8463a"] : ["#7be0b0", "#2d9a6c"]}
                start={{ x: 0.2, y: 0 }}
                end={{ x: 0.8, y: 1 }}
                style={styles.micBtn}
              >
                {voiceState === "processing" ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Ionicons
                    name={voiceState === "listening" ? "stop" : voiceState === "speaking" ? "mic-off-outline" : "mic"}
                    size={30}
                    color="#fff"
                  />
                )}
              </LinearGradient>
            </TouchableOpacity>
          </View>

          <TouchableOpacity onPress={handleClose} activeOpacity={0.8} accessibilityLabel="Back to chat" style={styles.sideBtn}>
            <Ionicons name="chatbubble-ellipses-outline" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
        <AiDisclaimer color="rgba(255,255,255,0.55)" style={{ marginTop: 14 }} />

      </LinearGradient>
      </BlurTargetView>

      {/* ── Daily limit alert: centered on top of a dark, blurred screen ── */}
      {limitAlert !== null && (
        <View style={styles.alertOverlay} accessibilityViewIsModal>
          <BlurView
            intensity={45}
            tint="dark"
            blurTarget={blurTargetRef}
            blurMethod="dimezisBlurViewSdk31Plus"
            style={styles.fill}
          />
          <View style={[styles.fill, { backgroundColor: "rgba(4,12,9,0.55)" }]} />
          <View style={styles.alertCard} accessibilityRole="alert">
            <Ionicons name="lock-closed-outline" size={40} color="#CD6C37" />
            <Text style={styles.alertTitle}>Daily Limit Reached</Text>
            <Text style={styles.alertMessage}>{limitAlert}</Text>
            <View style={styles.alertButtons}>
              <TouchableOpacity onPress={() => setLimitAlert(null)} activeOpacity={0.8} style={[styles.alertBtn, styles.alertBtnGhost]}>
                <Text style={styles.alertBtnGhostText}>OK</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  handleClose();
                  setTimeout(() => openPlans("basic"), 500);
                }}
                activeOpacity={0.85}
                style={[styles.alertBtn, styles.alertBtnPrimary]}
              >
                <Text style={styles.alertBtnPrimaryText}>See Plans</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
    </Modal>
  );
};

const STATUS_LABEL: Record<VoiceState, string> = {
  idle: "Tap the mic to talk",
  listening: "Listening… just talk",
  processing: "Thinking…",
  speaking: "Ino is speaking…",
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  closePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  closePillText: { color: "#fff", fontSize: 14, fontWeight: "600" },
  contextText: { marginTop: 8, color: "rgba(255,255,255,0.55)", fontSize: 12.5 },
  statusText: {
    marginTop: 26,
    textAlign: "center",
    color: "#fff",
    fontSize: 17,
    fontWeight: "600",
    letterSpacing: 0.3,
  },
  youSaid: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 14,
    textAlign: "center",
    marginBottom: 10,
    fontStyle: "italic",
  },
  headline: {
    color: "#fff",
    fontSize: 22,
    lineHeight: 31,
    fontWeight: "500",
    textAlign: "center",
  },
  headlineFaded: { color: "rgba(255,255,255,0.5)" },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  alertOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingBottom: 60, // a little above the middle
  },
  alertCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 16,
    borderRadius: 24,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 18,
    alignItems: "center",
  },
  alertTitle: { marginTop: 10, fontSize: 18, fontWeight: "800", color: "#111827", textAlign: "center" },
  alertMessage: { marginTop: 8, fontSize: 14.5, lineHeight: 21, color: "#4b5563", textAlign: "center" },
  alertButtons: { flexDirection: "row", gap: 10, marginTop: 18, alignSelf: "stretch" },
  alertBtn: { flex: 1, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  alertBtnGhost: { borderWidth: 1.5, borderColor: "#e5e7eb" },
  alertBtnGhostText: { fontSize: 15, fontWeight: "700", color: "#374151" },
  alertBtnPrimary: { backgroundColor: "#194132" },
  alertBtnPrimaryText: { fontSize: 15, fontWeight: "700", color: "#fff" },
  speakerLabel: {
    color: "rgba(170,255,215,0.75)",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.4,
    textAlign: "center",
    marginBottom: 8,
  },
  headlineUser: { color: "rgba(255,255,255,0.85)", fontStyle: "italic" },
  errorText: { marginTop: 10, color: "#fca5a5", fontSize: 13, textAlign: "center" },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 34,
  },
  sideBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  micHalo: {
    position: "absolute",
    backgroundColor: "rgba(140,240,195,0.08)",
    borderWidth: 1,
    borderColor: "rgba(170,255,215,0.15)",
  },
  micBtn: {
    width: MIC_SIZE,
    height: MIC_SIZE,
    borderRadius: MIC_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#5fe0a5",
    shadowOpacity: 0.5,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
});

export default InoVoiceModal;
