import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { SafeAreaView } from "react-native-safe-area-context";
import { HugeIcon } from "../components/HugeIcon";
import { LiveScreenView } from "../components/LiveScreenView";
import { PcSocketClient } from "../services/pcSocket";
import { ConnectionState, MonitorInfo, PcDevice } from "../services/types";
import { colors, radius, space, typeScale } from "../theme/tokens";

interface ControllerScreenProps {
  device: PcDevice;
  pin: string;
  onDisconnect: () => void;
}

type Mode = "trackpad" | "screen" | "keyboard";

const QUICK_KEYS: Array<{ label: string; key: string }> = [
  { label: "Esc", key: "escape" },
  { label: "Tab", key: "tab" },
  { label: "Alt+Tab", key: "alt_tab" },
  { label: "Win", key: "win" },
  { label: "Copiar", key: "copy" },
  { label: "Colar", key: "paste" },
  { label: "Vol -", key: "volume_down" },
  { label: "Vol +", key: "volume_up" },
  { label: "Mudo", key: "volume_mute" },
  { label: "Play", key: "media_play_pause" },
];

export function ControllerScreen({ device, pin, onDisconnect }: ControllerScreenProps) {
  const [connState, setConnState] = useState<ConnectionState>("connecting");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("trackpad");
  const [frameUri, setFrameUri] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ x: 0.5, y: 0.5 });
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [activeMonitor, setActiveMonitor] = useState(1);
  const [qualityPreset, setQualityPreset] = useState<"fast" | "balanced" | "sharp">("balanced");
  const [textDraft, setTextDraft] = useState("");
  const [sensitivityPreset, setSensitivityPreset] = useState<"low" | "normal" | "high">("normal");

  const sensitivityRef = useRef(1.85);
  useEffect(() => {
    sensitivityRef.current =
      sensitivityPreset === "low" ? 1.25 : sensitivityPreset === "high" ? 2.65 : 1.85;
  }, [sensitivityPreset]);

  const clientRef = useRef<PcSocketClient | null>(null);
  const lastTouchRef = useRef<{ x: number; y: number; time: number; moved: boolean; fingers: number }>({
    x: 0,
    y: 0,
    time: 0,
    moved: false,
    fingers: 1,
  });

  useEffect(() => {
    const client = new PcSocketClient({
      onStateChange: (state, msg) => {
        setConnState(state);
        setErrorText(msg ?? null);
      },
      onFrame: (uri) => setFrameUri(uri),
      onCursor: (x, y) => setCursor({ x, y }),
      onMonitors: (list) => setMonitors(list),
    });
    clientRef.current = client;
    client.connect(device, pin);
    return () => client.disconnect();
  }, [device, pin]);

  // Ativa/desativa captura de tela sob demanda para economizar bateria e banda
  useEffect(() => {
    if (connState !== "connected") return;
    const presetConfig =
      qualityPreset === "fast"
        ? { fps: 12, quality: 45, width: 760 }
        : qualityPreset === "sharp"
          ? { fps: 16, quality: 72, width: 1280 }
          : { fps: 18, quality: 58, width: 960 };

    clientRef.current?.setScreenStream(mode === "screen", {
      monitor: activeMonitor,
      ...presetConfig,
    });
  }, [connState, mode, activeMonitor, qualityPreset]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          const touches = evt.nativeEvent.touches;
          lastTouchRef.current = {
            x: evt.nativeEvent.pageX,
            y: evt.nativeEvent.pageY,
            time: Date.now(),
            moved: false,
            fingers: touches.length || 1,
          };
        },
        onPanResponderMove: (evt) => {
          const touches = evt.nativeEvent.touches;
          const fingers = Math.max(touches.length || 1, lastTouchRef.current.fingers);
          const dx = evt.nativeEvent.pageX - lastTouchRef.current.x;
          const dy = evt.nativeEvent.pageY - lastTouchRef.current.y;

          if (Math.abs(dx) > 1.2 || Math.abs(dy) > 1.2) {
            lastTouchRef.current.moved = true;
          }
          lastTouchRef.current.x = evt.nativeEvent.pageX;
          lastTouchRef.current.y = evt.nativeEvent.pageY;
          lastTouchRef.current.fingers = fingers;

          if (touches.length >= 2) {
            clientRef.current?.scroll(0, -dy * 0.1);
          } else {
            // Curva natural de aceleração: precisão em movimento lento, alcance rápido em arraste veloz
            const speed = Math.hypot(dx, dy);
            const accel = speed < 3 ? 0.9 : Math.min(2.4, 0.9 + (speed - 3) * 0.085);
            const gain = sensitivityRef.current * accel;
            clientRef.current?.queueMove(dx * gain, dy * gain);
          }
        },
        onPanResponderRelease: () => {
          const elapsed = Date.now() - lastTouchRef.current.time;
          if (!lastTouchRef.current.moved && elapsed < 240) {
            const btn = lastTouchRef.current.fingers >= 2 ? "right" : "left";
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            clientRef.current?.click(btn, 1);
          }
        },
      }),
    []
  );

  const sendDraft = () => {
    if (!textDraft) return;
    clientRef.current?.sendText(textDraft);
    setTextDraft("");
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <View style={styles.deviceHead}>
          <Text style={styles.deviceName} numberOfLines={1}>
            {device.name}
          </Text>
          <Text style={[styles.deviceMeta, connState !== "connected" && { color: colors.muted }]}>
            {connState === "connected"
              ? `Conectado em ${device.ip}:${device.port}`
              : connState === "connecting"
                ? `Conectando a ${device.ip}:${device.port}…`
                : connState === "authenticating"
                  ? "Validando PIN…"
                  : "Desconectado"}
          </Text>
        </View>

        {connState !== "connected" && connState !== "connecting" && (
          <Pressable
            onPress={() => clientRef.current?.connect(device, pin)}
            style={styles.disconnectBtn}
            accessibilityLabel="Tentar reconectar"
          >
            <HugeIcon name="reload" size={20} color={colors.accent} />
          </Pressable>
        )}

        <Pressable
          onPress={onDisconnect}
          style={styles.disconnectBtn}
          accessibilityLabel="Desconectar do PC"
        >
          <HugeIcon name="power" size={20} color={colors.ink} />
        </Pressable>
      </View>

      <View style={styles.segmentedRail}>
        {(
          [
            { id: "trackpad", label: "Trackpad", icon: "mouse" },
            { id: "screen", label: "Tela ao vivo", icon: "eye" },
            { id: "keyboard", label: "Teclado", icon: "setting" },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => setMode(tab.id)}
              style={[styles.railItem, active && styles.railItemActive]}
            >
              <HugeIcon
                name={tab.icon}
                size={16}
                color={active ? colors.accent : colors.muted}
              />
              <Text style={[styles.railLabel, active && styles.railLabelActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {errorText && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorText}</Text>
        </View>
      )}

      {mode === "trackpad" && (
        <View style={styles.padContainer}>
          <View style={styles.padSurface} {...panResponder.panHandlers}>
            <Text style={styles.padHint}>1 dedo move</Text>
            <Text style={styles.padHintSub}>Toque para clicar ou use dois dedos para rolar</Text>
          </View>

          <View style={styles.sensRow}>
            <Text style={styles.sensLabel}>Velocidade</Text>
            <View style={styles.sensRail}>
              {(
                [
                  { id: "low", label: "Preciso" },
                  { id: "normal", label: "Normal" },
                  { id: "high", label: "Rápido" },
                ] as const
              ).map((item) => {
                const active = sensitivityPreset === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setSensitivityPreset(item.id)}
                    style={[styles.sensBtn, active && styles.sensBtnActive]}
                  >
                    <Text style={[styles.sensBtnText, active && styles.sensBtnTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.mouseButtons}>
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                clientRef.current?.click("left");
              }}
              style={({ pressed }) => [styles.clickBtn, pressed && styles.clickBtnPressed]}
            >
              <Text style={styles.clickBtnText}>Esquerdo</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                clientRef.current?.click("middle");
              }}
              style={({ pressed }) => [styles.midBtn, pressed && styles.clickBtnPressed]}
            >
              <Text style={styles.clickBtnText}>Meio</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                clientRef.current?.click("right");
              }}
              style={({ pressed }) => [styles.clickBtn, pressed && styles.clickBtnPressed]}
            >
              <Text style={styles.clickBtnText}>Direito</Text>
            </Pressable>
          </View>
        </View>
      )}

      {mode === "screen" && (
        <ScrollView contentContainerStyle={styles.screenScroll}>
          <LiveScreenView
            frameUri={frameUri}
            cursor={cursor}
            monitors={monitors}
            activeMonitor={activeMonitor}
            qualityPreset={qualityPreset}
            onSelectMonitor={setActiveMonitor}
            onSelectQuality={setQualityPreset}
            onTapScreen={(nx, ny, right) =>
              clientRef.current?.absClick(nx, ny, right ? "right" : "left", 1)
            }
          />
          <View style={styles.miniPad} {...panResponder.panHandlers}>
            <Text style={styles.padHintSub}>Trackpad fino para ajuste de precisão</Text>
          </View>
        </ScrollView>
      )}

      {mode === "keyboard" && (
        <ScrollView contentContainerStyle={styles.keyboardScroll}>
          <View style={styles.inputRow}>
            <TextInput
              value={textDraft}
              onChangeText={setTextDraft}
              onSubmitEditing={sendDraft}
              placeholder="Digite para enviar ao PC…"
              placeholderTextColor={colors.muted}
              style={styles.textInput}
              returnKeyType="send"
            />
            <Pressable onPress={sendDraft} style={styles.sendBtn}>
              <Text style={styles.sendBtnText}>Enviar</Text>
            </Pressable>
          </View>

          <View style={styles.rowActions}>
            <Pressable
              onPress={() => clientRef.current?.sendKey("backspace")}
              style={styles.keyWide}
            >
              <Text style={styles.keyText}>Backspace</Text>
            </Pressable>
            <Pressable
              onPress={() => clientRef.current?.sendKey("enter")}
              style={styles.keyWide}
            >
              <Text style={styles.keyText}>Enter</Text>
            </Pressable>
          </View>

          <View style={styles.quickGrid}>
            {QUICK_KEYS.map((item) => (
              <Pressable
                key={item.key}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  clientRef.current?.sendKey(item.key);
                }}
                style={({ pressed }) => [styles.quickKey, pressed && styles.clickBtnPressed]}
              >
                <Text style={styles.keyText}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
    paddingHorizontal: space[16],
    gap: space[16],
  },
  topBar: {
    height: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[12],
  },
  deviceHead: {
    flex: 1,
  },
  deviceName: {
    ...typeScale.titleLarge,
    color: colors.ink,
  },
  deviceMeta: {
    ...typeScale.bodySmall,
    color: colors.accent,
  },
  disconnectBtn: {
    width: 48,
    height: 48,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentedRail: {
    flexDirection: "row",
    backgroundColor: colors.paper2,
    borderRadius: radius[12],
    padding: space[4],
    borderWidth: 1,
    borderColor: colors.rule,
    gap: space[4],
  },
  railItem: {
    flex: 1,
    height: 44,
    borderRadius: radius[8],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space[6],
  },
  railItemActive: {
    backgroundColor: colors.paper3,
    borderTopWidth: 1,
    borderTopColor: colors.topLight,
  },
  railLabel: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  railLabelActive: {
    color: colors.ink,
  },
  errorBanner: {
    backgroundColor: colors.dangerTint,
    borderRadius: radius[12],
    padding: space[12],
  },
  errorText: {
    ...typeScale.bodyMedium,
    color: colors.danger,
  },
  padContainer: {
    flex: 1,
    gap: space[12],
    paddingBottom: space[16],
  },
  padSurface: {
    flex: 1,
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
    gap: space[4],
    padding: space[24],
  },
  padHint: {
    ...typeScale.titleMedium,
    color: colors.ink2,
  },
  padHintSub: {
    ...typeScale.bodySmall,
    color: colors.muted,
    textAlign: "center",
  },
  mouseButtons: {
    flexDirection: "row",
    gap: space[8],
  },
  sensRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[12],
  },
  sensLabel: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  sensRail: {
    flexDirection: "row",
    backgroundColor: colors.paper2,
    borderRadius: radius[12],
    padding: space[4],
    borderWidth: 1,
    borderColor: colors.rule,
    gap: space[4],
  },
  sensBtn: {
    height: 36,
    paddingHorizontal: space[12],
    borderRadius: radius[8],
    alignItems: "center",
    justifyContent: "center",
  },
  sensBtnActive: {
    backgroundColor: colors.paper3,
  },
  sensBtnText: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  sensBtnTextActive: {
    color: colors.accent,
  },
  clickBtn: {
    flex: 2,
    height: 56,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
  },
  midBtn: {
    flex: 1,
    height: 56,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule,
    alignItems: "center",
    justifyContent: "center",
  },
  clickBtnPressed: {
    backgroundColor: colors.paper3,
    borderColor: colors.accent,
  },
  clickBtnText: {
    ...typeScale.labelLarge,
    color: colors.ink,
  },
  screenScroll: {
    gap: space[16],
    paddingBottom: space[24],
  },
  miniPad: {
    height: 140,
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    borderWidth: 1,
    borderColor: colors.rule,
    alignItems: "center",
    justifyContent: "center",
  },
  keyboardScroll: {
    gap: space[16],
    paddingBottom: space[24],
  },
  inputRow: {
    flexDirection: "row",
    gap: space[8],
  },
  textInput: {
    flex: 1,
    height: 56,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule2,
    paddingHorizontal: space[16],
    color: colors.ink,
    ...typeScale.bodyLarge,
  },
  sendBtn: {
    height: 56,
    paddingHorizontal: space[20],
    borderRadius: radius[12],
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  sendBtnText: {
    ...typeScale.labelLarge,
    color: colors.accentInk,
  },
  rowActions: {
    flexDirection: "row",
    gap: space[8],
  },
  keyWide: {
    flex: 1,
    height: 48,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
  },
  quickGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space[8],
  },
  quickKey: {
    minWidth: "30%",
    flexGrow: 1,
    height: 48,
    paddingHorizontal: space[12],
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule,
    alignItems: "center",
    justifyContent: "center",
  },
  keyText: {
    ...typeScale.labelLarge,
    color: colors.ink,
  },
});
