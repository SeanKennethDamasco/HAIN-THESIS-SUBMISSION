import React from "react";
import { Modal, View, TouchableOpacity, Image, StyleSheet } from "react-native";
import Text from "./Text";
import { useModalStore } from "../store/modalStore";

export default function AppModal() {
  const { visible, config, hideModal } = useModalStore();

  if (!config) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={hideModal}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {config.imageUrl && (
            <Image
              source={{ uri: config.imageUrl }}
              style={styles.image}
              resizeMode="cover"
            />
          )}
          <Text style={styles.title}>{config.title}</Text>
          {config.message ? (
            <Text style={styles.message}>{config.message}</Text>
          ) : null}
          <View style={styles.buttonRow}>
            {config.buttons.map((btn, i) => {
              const isPrimary = btn.style === "primary";
              const isDanger = btn.style === "danger";
              return (
                <TouchableOpacity
                  key={i}
                  onPress={() => {
                    hideModal();
                    btn.onPress();
                  }}
                  style={[
                    styles.button,
                    isPrimary && styles.buttonPrimary,
                    isDanger && styles.buttonDanger,
                    !isPrimary && !isDanger && styles.buttonSecondary,
                    config.buttons.length > 1 && i < config.buttons.length - 1 && { marginRight: 10 },
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.buttonText,
                      isPrimary && styles.buttonTextLight,
                      isDanger && styles.buttonTextLight,
                      !isPrimary && !isDanger && styles.buttonTextDark,
                    ]}
                  >
                    {btn.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 32,
  },
  card: {
    width: "100%",
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 12,
  },
  image: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    color: "#6b7280",
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 20,
  },
  buttonRow: {
    flexDirection: "row",
    marginTop: 8,
    width: "100%",
  },
  button: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  buttonPrimary: {
    backgroundColor: "#194132",
  },
  buttonDanger: {
    backgroundColor: "#ef4444",
  },
  buttonSecondary: {
    borderWidth: 1.5,
    borderColor: "#194132",
    backgroundColor: "transparent",
  },
  buttonText: {
    fontSize: 15,
    fontWeight: "700",
  },
  buttonTextLight: {
    color: "#ffffff",
  },
  buttonTextDark: {
    color: "#194132",
  },
});
