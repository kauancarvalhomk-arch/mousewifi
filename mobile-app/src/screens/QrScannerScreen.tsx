import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { SafeAreaView } from "react-native-safe-area-context";
import { parsePairingUri } from "../services/discovery";
import { PcDevice } from "../services/types";
import { colors, radius, space, typeScale } from "../theme/tokens";

interface QrScannerScreenProps {
  onScanned: (device: PcDevice, pin: string) => void;
  onCancel: () => void;
}

export function QrScannerScreen({ onScanned, onCancel }: QrScannerScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Aponte para o QR Code do MouseWifi Agent");

  if (!permission) {
    return <SafeAreaView style={styles.safe} />;
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.title}>Câmera para pareamento</Text>
        <Text style={styles.desc}>
          Permita acesso à câmera para ler o QR Code exibido pelo agente Python no PC.
        </Text>
        <Pressable onPress={requestPermission} style={styles.primaryBtn}>
          <Text style={styles.primaryText}>Permitir câmera</Text>
        </Pressable>
        <Pressable onPress={onCancel} style={styles.ghostBtn}>
          <Text style={styles.ghostText}>Voltar</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <CameraView
        style={styles.camera}
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={({ data }) => {
          if (scanned) return;
          const parsed = parsePairingUri(data);
          if (!parsed) {
            setStatusMsg("QR Code não pertence ao MouseWifi Agent. Tente o QR exibido no terminal do PC.");
            return;
          }
          setScanned(true);
          setStatusMsg(`Conectando a ${parsed.name} (${parsed.host}:${parsed.port})…`);
          onScanned(
            {
              id: `${parsed.host}:${parsed.port}`,
              name: parsed.name,
              os: "PC pareado",
              ip: parsed.host,
              port: parsed.port,
              width: 1920,
              height: 1080,
              room: parsed.room,
              pin: parsed.pin,
              online: true,
              source: "lan",
            },
            parsed.pin
          );
        }}
      />

      <View style={styles.overlay}>
        <Text style={styles.overlayText}>{statusMsg}</Text>
        <Pressable onPress={onCancel} style={styles.cancelBtn}>
          <Text style={styles.ghostText}>Cancelar</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  center: {
    flex: 1,
    backgroundColor: colors.paper,
    padding: space[24],
    alignItems: "center",
    justifyContent: "center",
    gap: space[16],
  },
  title: {
    ...typeScale.headlineSmall,
    color: colors.ink,
  },
  desc: {
    ...typeScale.bodyMedium,
    color: colors.muted,
    textAlign: "center",
  },
  camera: {
    flex: 1,
  },
  overlay: {
    position: "absolute",
    bottom: space[32],
    left: space[16],
    right: space[16],
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    borderWidth: 1,
    borderColor: colors.rule2,
    padding: space[16],
    alignItems: "center",
    gap: space[12],
  },
  overlayText: {
    ...typeScale.bodyMedium,
    color: colors.ink,
  },
  primaryBtn: {
    height: 56,
    paddingHorizontal: space[24],
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    ...typeScale.labelLarge,
    color: colors.accentInk,
  },
  cancelBtn: {
    height: 48,
    paddingHorizontal: space[24],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
  },
  ghostBtn: {
    height: 48,
    paddingHorizontal: space[24],
    alignItems: "center",
    justifyContent: "center",
  },
  ghostText: {
    ...typeScale.labelLarge,
    color: colors.ink,
  },
});
