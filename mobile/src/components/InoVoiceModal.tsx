import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Modal,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import { LinearGradient } from "expo-linear-gradient";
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

const { width: W } = Dimensions.get("window");
const ORB_SIZE = Math.round(W * 0.72);

type VoiceState = "idle" | "listening" | "processing" | "speaking";

// Force MPEG4/AAC on both platforms — Scribe only accepts m4a/mp3/wav/webm, NOT 3gpp
const RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: ".m4a",
  numberOfChannels: 1,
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

// ─── Animated Orb ─────────────────────────────────────────────────────────────
const Orb: React.FC<{ state: VoiceState }> = ({ state }) => {
  const outerScale = useRef(new Animated.Value(1)).current;
  const innerScale = useRef(new Animated.Value(0.55)).current;
  const rotation   = useRef(new Animated.Value(0)).current;
  const glowOpacity = useRef(new Animated.Value(0.4)).current;

  const rotateAnim = useRef<Animated.CompositeAnimation | null>(null);
  const pulseAnim  = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    // Always rotate — just change speed via duration
    const duration =
      state === "processing" ? 1000 :
      state === "listening"  ? 2000 :
      state === "speaking"   ? 1800 : 4000;

    rotateAnim.current?.stop();
    rotateAnim.current = Animated.loop(
      Animated.timing(rotation, { toValue: 1, duration, useNativeDriver: true, easing: (t) => t })
    );
    rotateAnim.current.start();

    return () => rotateAnim.current?.stop();
  }, [state]); // eslint-disable-line

  useEffect(() => {
    pulseAnim.current?.stop();

    if (state === "idle") {
      pulseAnim.current = Animated.loop(
        Animated.sequence([
          Animated.timing(outerScale, { toValue: 1.04, duration: 1800, useNativeDriver: true }),
          Animated.timing(outerScale, { toValue: 0.97, duration: 1800, useNativeDriver: true }),
        ])
      );
    } else if (state === "listening") {
      pulseAnim.current = Animated.loop(
        Animated.sequence([
          Animated.timing(outerScale, { toValue: 1.12, duration: 500, useNativeDriver: true }),
          Animated.timing(outerScale, { toValue: 0.94, duration: 500, useNativeDriver: true }),
        ])
      );
    } else if (state === "speaking") {
      pulseAnim.current = Animated.loop(
        Animated.sequence([
          Animated.timing(outerScale, { toValue: 1.08, duration: 700, useNativeDriver: true }),
          Animated.timing(outerScale, { toValue: 0.96, duration: 700, useNativeDriver: true }),
        ])
      );
    } else {
      // processing — steady
      outerScale.setValue(1);
    }

    // Inner highlight pulse
    const innerTarget = state === "listening" ? 0.75 : state === "speaking" ? 0.7 : 0.55;
    Animated.timing(innerScale, { toValue: innerTarget, duration: 400, useNativeDriver: true }).start();

    // Glow pulse
    const glowTarget = state === "idle" ? 0.3 : state === "listening" ? 0.7 : state === "speaking" ? 0.6 : 0.4;
    Animated.timing(glowOpacity, { toValue: glowTarget, duration: 400, useNativeDriver: true }).start();

    pulseAnim.current?.start();
    return () => pulseAnim.current?.stop();
  }, [state]); // eslint-disable-line

  const spin = rotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  return (
    <View style={{ width: ORB_SIZE, height: ORB_SIZE, alignItems: "center", justifyContent: "center" }}>
      {/* Outer glow ring */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: ORB_SIZE / 2, opacity: glowOpacity },
        ]}
      >
        <LinearGradient
          colors={["rgba(74,222,128,0.35)", "rgba(25,65,50,0.15)", "transparent"]}
          style={{ width: "100%", height: "100%", borderRadius: ORB_SIZE / 2 }}
        />
      </Animated.View>

      {/* Main orb with rotation */}
      <Animated.View
        style={{
          width: ORB_SIZE * 0.88,
          height: ORB_SIZE * 0.88,
          borderRadius: (ORB_SIZE * 0.88) / 2,
          overflow: "hidden",
          transform: [{ scale: outerScale }, { rotate: spin }],
        }}
      >
        <LinearGradient
          colors={["#4ade80", "#194132", "#0d2b1f", "#2d6a4f", "#4ade80"]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          locations={[0, 0.25, 0.5, 0.75, 1]}
          style={{ width: "100%", height: "100%", borderRadius: (ORB_SIZE * 0.88) / 2 }}
        />
      </Animated.View>

      {/* Inner highlight (white sheen) */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: ORB_SIZE / 2,
            overflow: "hidden",
            transform: [{ scale: innerScale }],
            opacity: 0.45,
          },
        ]}
      >
        <LinearGradient
          colors={["rgba(255,255,255,0.9)", "rgba(255,255,255,0)"]}
          start={{ x: 0.2, y: 0 }}
          end={{ x: 0.8, y: 1 }}
          style={{ width: "100%", height: "100%", borderRadius: ORB_SIZE / 2 }}
        />
      </Animated.View>

      {/* Ino logo centered on orb */}
      <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <Image
          source={require("../../assets/images/ino.png")}
          style={{ width: ORB_SIZE * 0.32, height: ORB_SIZE * 0.32 }}
          resizeMode="contain"
        />
      </View>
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
}) => {
  const insets = useSafeAreaInsets();

  const [voiceState,  setVoiceState]  = useState<VoiceState>("idle");
  const [statusText,  setStatusText]  = useState("Tap the orb to speak");
  const [transcript,  setTranscript]  = useState("");
  const [lastReply,   setLastReply]   = useState("");

  const recordingRef = useRef<AudioRecorder | null>(null);
  const soundRef     = useRef<AudioPlayer | null>(null);

  // ── Set audio mode for playback on open ──────────────────────────────────
  useEffect(() => {
    if (visible) {
      setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      }).catch(() => {});
    } else {
      stopAll();
    }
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
    setTranscript("");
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

      const res = await ApiClient.post<{ audio: string }>("/ino/speak", { text });
      const base64 = res.data.audio;
      if (!base64) throw new Error("Empty audio");

      const uri = `${FileSystem.cacheDirectory}ino_voice_${Date.now()}.mp3`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: "base64" });

      const player = createAudioPlayer({ uri });
      player.volume = 1.0;
      // @ts-expect-error expo-audio's EventEmitter.addListener() isn't resolved by TS in this workspace
      player.addListener("playbackStatusUpdate", (status: AudioStatus) => {
        if (status.isLoaded && status.didJustFinish) {
          setVoiceState("idle");
          setStatusText("Tap the orb to speak");
        }
      });
      player.play();
      soundRef.current = player;
    } catch (e) {
      console.error("[Voice] playReply error:", e);
      setVoiceState("idle");
      setStatusText("Tap the orb to speak");
      Speech.speak(stripEmojiForSpeech(text), { language: "en-US", pitch: 1.05, rate: 0.92 });
    }
  }, []); // eslint-disable-line

  // ── Send transcript to Mistral RAG chat ───────────────────────────────────
  const sendToChat = useCallback(async (text: string) => {
    setVoiceState("processing");
    setStatusText("Thinking…");
    try {
      const ingredientDetails = matchedIngredients.join(", ");
      const res = await ApiClient.post<{ reply: string }>("/ino/chat", {
        message: text,
        history: history.slice(-10),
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
      await playReply(reply);
    } catch {
      setVoiceState("idle");
      setStatusText("Something went wrong. Try again.");
    }
  }, [recipeName, currentStep, totalSteps, instructions, matchedIngredients, missingIngredients, servings, history, playReply]); // eslint-disable-line

  // ── Start recording ───────────────────────────────────────────────────────
  const startRecording = useCallback(async () => {
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        setStatusText("Microphone permission denied");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false });
      const recording = new AudioModule.AudioRecorder(RECORDING_OPTIONS);
      await recording.prepareToRecordAsync();
      recording.record();
      recordingRef.current = recording;
      setVoiceState("listening");
      setStatusText("Listening… tap to stop");
      setTranscript("");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (err) {
      setStatusText("Could not start recording");
      console.error("[Voice] startRecording error:", err);
    }
  }, []);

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

  // ── Orb tap handler ───────────────────────────────────────────────────────
  const handleOrbPress = useCallback(() => {
    if (voiceState === "listening") {
      stopRecording();
    } else if (voiceState === "idle") {
      startRecording();
    } else if (voiceState === "speaking") {
      if (soundRef.current) {
        try { soundRef.current.pause(); soundRef.current.remove(); } catch {}
        soundRef.current = null;
      }
      Speech.stop();
      setVoiceState("idle");
      setStatusText("Tap the orb to speak");
    }
    // ignore taps while processing
  }, [voiceState, startRecording, stopRecording]); // eslint-disable-line

  const handleClose = useCallback(async () => {
    await stopAll();
    onClose();
  }, [stopAll, onClose]);

  // ── State config ─────────────────────────────────────────────────────────
  const stateConfig = {
    idle:       { label: "Tap to speak",    icon: "mic-outline" as const,         pillText: "#6b7280" },
    listening:  { label: "Listening",       icon: "radio-outline" as const,       pillText: "#374151" },
    processing: { label: "Thinking…",       icon: "hourglass-outline" as const,   pillText: "#374151" },
    speaking:   { label: "Ino is speaking", icon: "volume-high-outline" as const, pillText: "#374151" },
  };
  const cfg = stateConfig[voiceState];

  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={handleClose}>
      <StatusBar barStyle="dark-content" backgroundColor="#f8fafc" />
      <View style={[styles.container, { paddingTop: insets.top }]}>

        {/* ── Top bar ── */}
        <View style={styles.topBar}>
          <TouchableOpacity onPress={handleClose} style={styles.closeBtn} activeOpacity={0.7}>
            <Ionicons name="chevron-down" size={22} color="#6b7280" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.titleText}>Ino · Voice Mode</Text>
            {recipeName ? (
              <Text style={styles.subtitleText} numberOfLines={1}>
                {recipeName} · Step {currentStep + 1}
              </Text>
            ) : null}
          </View>
        </View>

        {/* ── Orb ── */}
        <View style={styles.orbWrap}>
          <TouchableOpacity onPress={handleOrbPress} activeOpacity={0.9}>
            <Orb state={voiceState} />
          </TouchableOpacity>
        </View>

        {/* ── Status pill + transcript card ── */}
        <View style={styles.statusWrap}>

          {/* State label */}
          <View style={styles.statePill}>
            <Ionicons name={cfg.icon} size={15} color={cfg.pillText} />
            <Text style={[styles.statePillText, { color: cfg.pillText }]}>{cfg.label}</Text>
          </View>

          {/* Transcript card — shows what the user said */}
          {!!transcript && (
            <View style={styles.transcriptCard}>
              <Text style={styles.transcriptLabel}>You said</Text>
              <Text style={styles.transcriptText} numberOfLines={4}>{transcript}</Text>
            </View>
          )}

          {/* Reply card — shows what Ino is saying */}
          {!!lastReply && voiceState === "speaking" && (
            <View style={styles.replyCard}>
              <Text style={styles.replyLabel}>Ino</Text>
              <Text style={styles.replyText} numberOfLines={4}>{lastReply}</Text>
            </View>
          )}

          {/* Idle hint */}
          {voiceState === "idle" && !transcript && (
            <Text style={styles.hintText}>Ask Ino anything about the recipe</Text>
          )}
        </View>

        {/* ── Bottom hang-up button ── */}
        <View style={[styles.bottomBar, { paddingBottom: insets.bottom + 24 }]}>
          <TouchableOpacity onPress={handleClose} style={styles.hangupBtn} activeOpacity={0.8}>
            <Ionicons name="call" size={28} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.hangupLabel}>End call</Text>
        </View>
      </View>
    </Modal>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f8fafc",
    alignItems: "center",
  },
  topBar: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.07)",
    alignItems: "center", justifyContent: "center",
  },
  titleText: {
    fontSize: 17,
    fontWeight: "700",
    color: "#111827",
  },
  subtitleText: {
    fontSize: 12,
    color: "#6b7280",
    marginTop: 1,
  },
  orbWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -20,
  },
  statusWrap: {
    width: "100%",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingBottom: 16,
    gap: 14,
  },
  statePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statePillText: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  transcriptCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    elevation: 2,
  },
  transcriptLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 6,
  },
  transcriptText: {
    fontSize: 15,
    color: "#111827",
    lineHeight: 22,
    fontWeight: "500",
  },
  replyCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    shadowColor: "#000",
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 8,
    elevation: 2,
  },
  replyLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 6,
  },
  replyText: {
    fontSize: 15,
    color: "#111827",
    lineHeight: 22,
    fontWeight: "500",
  },
  hintText: {
    fontSize: 13,
    color: "#9ca3af",
    fontStyle: "italic",
    textAlign: "center",
  },
  bottomBar: {
    alignItems: "center",
    gap: 8,
  },
  hangupBtn: {
    width: 64, height: 64, borderRadius: 32,
    backgroundColor: "#ef4444",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOpacity: 0.35,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 8,
  },
  hangupLabel: {
    fontSize: 13,
    color: "#9ca3af",
    fontWeight: "500",
  },
});

export default InoVoiceModal;
