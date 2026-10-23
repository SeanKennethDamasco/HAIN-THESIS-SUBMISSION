import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Share,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import Text from "../../components/Text";
import { useTheme } from "../../hooks/useTheme";
import { getApiErrorMessage } from "../../api/errorMessage";
import { dataExportApi, ExportFormat, ExportModule } from "../../api/dataExportApi";
import { SkeletonList } from "../../components/Skeleton";

const BRAND = "#194132";

type Delivery = "device" | "email";

const MODULE_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  profile: "person-outline",
  posts: "images-outline",
  comments: "chatbubble-outline",
  activity: "heart-outline",
  connections: "people-outline",
  meal_plans: "calendar-outline",
  pantry: "basket-outline",
  grocery: "cart-outline",
  food_log: "nutrition-outline",
  ino: "sparkles-outline",
  billing: "card-outline",
  notifications: "notifications-outline",
  support: "help-buoy-outline",
};

const itemsLabel = (count: number | null) =>
  count === null ? "" : count === 1 ? "1 item" : `${count.toLocaleString()} items`;

/**
 * Saves the export as a .pdf report or .json file.
 * Android: the user picks a folder (e.g. Downloads) and the file is written there.
 * iOS: the share sheet opens, with "Save to Files", AirDrop, Mail and so on.
 * Returns false if the user backed out.
 */
async function saveExportFile(
  fileName: string,
  contents: string,
  kind: { mime: string; encoding: FileSystem.EncodingType },
): Promise<boolean> {
  if (Platform.OS === "android") {
    const saf = FileSystem.StorageAccessFramework;
    const permission = await saf.requestDirectoryPermissionsAsync();
    if (!permission.granted) return false;
    const fileUri = await saf.createFileAsync(permission.directoryUri, fileName, kind.mime);
    await FileSystem.writeAsStringAsync(fileUri, contents, { encoding: kind.encoding });
    return true;
  }

  const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
  await FileSystem.writeAsStringAsync(fileUri, contents, { encoding: kind.encoding });
  const result = await Share.share({ url: fileUri, title: fileName });
  return result.action !== Share.dismissedAction;
}

/** Settings → Download your data: pick the parts of HAIN to export. */
export default function DataExportScreen() {
  const navigation = useNavigation();
  const theme = useTheme();
  const hairline = theme.isDark ? "#2c2c2e" : "#ECEEF0";

  const [modules, setModules] = useState<ExportModule[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [delivery, setDelivery] = useState<Delivery>("device");
  const [format, setFormat] = useState<ExportFormat>("pdf");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const list = await dataExportApi.getModules();
      setModules(list);
      setLoadError(null);
    } catch (err) {
      setLoadError(getApiErrorMessage(err, "Could not load your data categories."));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const allSelected = modules.length > 0 && selected.size === modules.length;
  const selectedKeys = useMemo(
    () => modules.filter((m) => selected.has(m.key)).map((m) => m.key),
    [modules, selected],
  );

  const toggle = (key: string) => {
    setDoneMessage(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    setDoneMessage(null);
    setSelected(allSelected ? new Set() : new Set(modules.map((m) => m.key)));
  };

  const runExport = async () => {
    if (selectedKeys.length === 0 || isExporting) return;
    setIsExporting(true);
    setDoneMessage(null);
    try {
      if (delivery === "email") {
        const result = await dataExportApi.email(selectedKeys, format);
        setDoneMessage(`Sent to ${result.sent_to}. Check your inbox, or your spam folder if you don't see it.`);
      } else {
        const result = await dataExportApi.download(selectedKeys, format);
        const saved =
          result.format === "pdf"
            ? await saveExportFile(result.file_name, result.content_base64, {
                mime: "application/pdf",
                encoding: FileSystem.EncodingType.Base64,
              })
            : await saveExportFile(result.file_name, JSON.stringify(result.export, null, 2), {
                mime: "application/json",
                encoding: FileSystem.EncodingType.UTF8,
              });
        if (saved) setDoneMessage(`Saved ${result.file_name}.`);
      }
    } catch (err) {
      Alert.alert("Export failed", getApiErrorMessage(err, "Could not export your data. Please try again."));
    } finally {
      setIsExporting(false);
    }
  };

  const Header = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        height: 52,
        paddingHorizontal: 12,
        borderBottomWidth: 1,
        borderBottomColor: hairline,
      }}
    >
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        style={{ padding: 4 }}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <Ionicons name="chevron-back" size={26} color={theme.text} />
      </TouchableOpacity>
      <View style={{ position: "absolute", left: 0, right: 0, alignItems: "center" }} pointerEvents="none">
        <Text style={{ fontSize: 17, fontWeight: "700", color: theme.text }}>Download your data</Text>
      </View>
    </View>
  );

  const Checkbox = ({ checked }: { checked: boolean }) => (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: 6,
        borderWidth: checked ? 0 : 1.5,
        borderColor: theme.textFaint,
        backgroundColor: checked ? BRAND : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked && <Ionicons name="checkmark" size={16} color="#fff" />}
    </View>
  );

  const ChoiceOption = ({
    active,
    onPress,
    icon,
    title,
    subtitle,
  }: {
    active: boolean;
    onPress: () => void;
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    subtitle: string;
  }) => {
    return (
      <TouchableOpacity
        onPress={() => {
          onPress();
          setDoneMessage(null);
        }}
        accessibilityRole="radio"
        accessibilityState={{ selected: active }}
        style={{
          flex: 1,
          padding: 12,
          borderRadius: 12,
          borderWidth: 1.5,
          borderColor: active ? BRAND : hairline,
          backgroundColor: active ? (theme.isDark ? "#1a3329" : "#EAF3EE") : theme.bgCard,
        }}
      >
        <Ionicons name={icon} size={20} color={active ? (theme.isDark ? "#7fbf9f" : BRAND) : theme.textMuted} />
        <Text style={{ marginTop: 6, fontSize: 14, fontWeight: "600", color: theme.text }}>{title}</Text>
        <Text style={{ marginTop: 2, fontSize: 12, color: theme.textMuted }}>{subtitle}</Text>
      </TouchableOpacity>
    );
  };

  const sectionLabel = {
    fontSize: 12,
    fontWeight: "600" as const,
    color: theme.textMuted,
    textTransform: "uppercase" as const,
    letterSpacing: 0.5,
    marginTop: 24,
    marginBottom: 10,
  };

  let body: React.ReactNode;
  if (isLoading) {
    body = <SkeletonList count={8} avatar={36} square />;
  } else if (loadError) {
    body = (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
        <Ionicons name="cloud-offline-outline" size={40} color={theme.textFaint} />
        <Text style={{ marginTop: 12, textAlign: "center", color: theme.textMuted }}>{loadError}</Text>
        <TouchableOpacity onPress={load} style={{ marginTop: 16, paddingVertical: 10, paddingHorizontal: 20 }}>
          <Text style={{ color: theme.isDark ? "#7fbf9f" : BRAND, fontWeight: "600" }}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  } else {
    body = (
      <>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
          <Text style={{ fontSize: 14, color: theme.textMuted, lineHeight: 20, marginBottom: 16 }}>
            Choose which parts of HAIN to include. You'll get a PDF report of your data with charts and
            tables, or a JSON file with every record.
          </Text>

          <View style={{ backgroundColor: theme.bgCard, borderRadius: 16, borderWidth: 1, borderColor: hairline }}>
            <TouchableOpacity
              onPress={toggleAll}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: allSelected }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingHorizontal: 16,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderBottomColor: hairline,
              }}
            >
              <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: theme.text }}>Select all</Text>
              <Checkbox checked={allSelected} />
            </TouchableOpacity>

            {modules.map((m, index) => {
              const checked = selected.has(m.key);
              return (
                <TouchableOpacity
                  key={m.key}
                  onPress={() => toggle(m.key)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  accessibilityLabel={`${m.label}. ${m.description}. ${itemsLabel(m.count)}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingHorizontal: 16,
                    paddingVertical: 12,
                    borderBottomWidth: index < modules.length - 1 ? 1 : 0,
                    borderBottomColor: hairline,
                  }}
                >
                  <Ionicons
                    name={MODULE_ICONS[m.key] ?? "document-outline"}
                    size={20}
                    color={theme.textMuted}
                    style={{ marginRight: 14 }}
                  />
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={{ fontSize: 15, color: theme.text }}>{m.label}</Text>
                    <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 2 }}>{m.description}</Text>
                    {m.count !== null && m.key !== "profile" && (
                      <Text style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}>{itemsLabel(m.count)}</Text>
                    )}
                  </View>
                  <Checkbox checked={checked} />
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={sectionLabel}>Format</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <ChoiceOption
              active={format === "pdf"}
              onPress={() => setFormat("pdf")}
              icon="document-text-outline"
              title="PDF report"
              subtitle="Summary, charts and tables"
            />
            <ChoiceOption
              active={format === "json"}
              onPress={() => setFormat("json")}
              icon="code-slash-outline"
              title="JSON file"
              subtitle="Every record, raw data"
            />
          </View>

          <Text style={sectionLabel}>How to get it</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <ChoiceOption
              active={delivery === "device"}
              onPress={() => setDelivery("device")}
              icon="phone-portrait-outline"
              title="Save to phone"
              subtitle={Platform.OS === "android" ? "Pick a folder" : "Save to Files"}
            />
            <ChoiceOption
              active={delivery === "email"}
              onPress={() => setDelivery("email")}
              icon="mail-outline"
              title="Email it to me"
              subtitle="Sent to your account email"
            />
          </View>

          {doneMessage && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginTop: 16,
                padding: 12,
                borderRadius: 12,
                backgroundColor: theme.isDark ? "#14321f" : "#dcfce7",
              }}
            >
              <Ionicons name="checkmark-circle" size={20} color="#15803d" />
              <Text style={{ flex: 1, marginLeft: 8, fontSize: 13, color: theme.isDark ? "#bbf7d0" : "#166534" }}>
                {doneMessage}
              </Text>
            </View>
          )}
        </ScrollView>

        <View style={{ padding: 16, borderTopWidth: 1, borderTopColor: hairline, backgroundColor: theme.bg }}>
          <TouchableOpacity
            onPress={runExport}
            disabled={selectedKeys.length === 0 || isExporting}
            accessibilityRole="button"
            style={{
              height: 50,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: BRAND,
              opacity: selectedKeys.length === 0 ? 0.4 : 1,
            }}
          >
            {isExporting ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>
                {selectedKeys.length === 0
                  ? "Choose what to export"
                  : `${delivery === "email" ? "Email" : "Export"} ${selectedKeys.length} ${
                      selectedKeys.length === 1 ? "category" : "categories"
                    }`}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }} edges={["top", "bottom"]}>
      {Header}
      {body}
    </SafeAreaView>
  );
}
