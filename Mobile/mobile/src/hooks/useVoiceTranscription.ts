import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  requestRecordingPermissionsAsync,
  IOSOutputFormat,
  AudioQuality,
} from "expo-audio";
import type { AudioRecorder, RecordingOptions } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import ApiClient from "../api/client";

/**
 * Tap-to-talk speech-to-text: start() records, stop() sends the audio to
 * /ino/transcribe (the same service Ino's voice mode uses) and resolves with
 * the text. Same recording settings as InoVoiceModal — the transcriber only
 * accepts m4a/mp3/wav/webm, so both platforms record MPEG-4/AAC.
 */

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

export type VoiceStatus = "idle" | "recording" | "transcribing";

export function useVoiceTranscription() {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<AudioRecorder | null>(null);

  // Stop any recording left running when the screen closes.
  useEffect(
    () => () => {
      const recorder = recorderRef.current;
      recorderRef.current = null;
      recorder?.stop().catch(() => {});
      setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    },
    [],
  );

  const start = useCallback(async () => {
    setError(null);
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        setError("Microphone permission is needed to record.");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false });
      const recorder = new AudioModule.AudioRecorder(RECORDING_OPTIONS);
      await recorder.prepareToRecordAsync();
      recorder.record();
      recorderRef.current = recorder;
      setStatus("recording");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch {
      setError("Couldn't start recording.");
      setStatus("idle");
    }
  }, []);

  /** Stops recording and returns the transcribed text ("" if nothing was heard). */
  const stop = useCallback(async (): Promise<string> => {
    const recorder = recorderRef.current;
    if (!recorder) return "";
    recorderRef.current = null;
    setStatus("transcribing");
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      const uri = recorder.uri;
      // @ts-expect-error expo-audio's SharedObject.release() isn't resolved by TS in this workspace
      recorder.release();
      if (!uri) throw new Error("No recording");
      const audio = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const res = await ApiClient.post<{ text: string }>(
        "/ino/transcribe",
        { audio, mimeType: "audio/m4a" },
        { timeout: 60000 },
      );
      const text = res.data.text?.trim() ?? "";
      if (!text) setError("Didn't catch that. Try again.");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      return text;
    } catch {
      setError("Couldn't turn that into text. Try again.");
      return "";
    } finally {
      setStatus("idle");
    }
  }, []);

  return { status, error, start, stop };
}
