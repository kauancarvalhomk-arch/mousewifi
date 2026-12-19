import React, { useState } from "react";
import { Image, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { MonitorInfo } from "../services/types";
import { colors, radius, space, typeScale } from "../theme/tokens";
import { HugeIcon } from "./HugeIcon";

interface LiveScreenViewProps {
  frameUri: string | null;
  cursor: { x: number; y: number };
  monitors: MonitorInfo[];
  activeMonitor: number;
  qualityPreset: "fast" | "balanced" | "sharp";
  onSelectMonitor: (index: number) => void;
  onSelectQuality: (preset: "fast" | "balanced" | "sharp") => void;
  onTapScreen: (nx: number, ny: number, rightClick?: boolean) => void;
}

export function LiveScreenView({
  frameUri,
  cursor,
  monitors,
  activeMonitor,
  qualityPreset,
  onSelectMonitor,
  onSelectQuality,
  onTapScreen,
}: LiveScreenViewProps) {
  const [box, setBox] = useState({ width: 1, height: 1 });
  const [tapRightMode, setTapRightMode] = useState(false);

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ width: Math.max(1, width), height: Math.max(1, height) });
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.screenFrame} onLayout={handleLayout}>
        {frameUri ? (
          <Pressable
            style={styles.touchArea}
            onPress={(e) => {
              const nx = e.nativeEvent.locationX / box.width;
              const ny = e.nativeEvent.locationY / box.height;
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onTapScreen(nx, ny, tapRightMode);
            }}
            onLongPress={(e) => {
              const nx = e.nativeEvent.locationX / box.width;
              const ny = e.nativeEvent.locationY / box.height;
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onTapScreen(nx, ny, true);
            }}
          >
            <Image source={{ uri: frameUri }} style={styles.image} resizeMode="stretch" />
            <View
              pointerEvents="none"
              style={[
                styles.cursorDot,
                {
                  left: Math.max(0, Math.min(box.width - 12, cursor.x * box.width - 6)),
                  top: Math.max(0, Math.min(box.height - 12, cursor.y * box.height - 6)),
                },
              ]}
            />
          </Pressable>
        ) : (
          <View style={styles.waiting}>
            <HugeIcon name="eye" size={24} color={colors.muted} />
            <Text style={styles.waitingText}>Aguardando frames da tela do PC…</Text>
          </View>
        )}
      </View>

      <View style={styles.controlsRow}>
        <View style={styles.segmentedRail}>
          {(
            [
              { id: "fast", label: "12 fps" },
              { id: "balanced", label: "18 fps" },
              { id: "sharp", label: "HD" },
            ] as const
          ).map((item) => {
            const active = qualityPreset === item.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => onSelectQuality(item.id)}
                style={[styles.railBtn, active && styles.railBtnActive]}
              >
                <Text style={[styles.railText, active && styles.railTextActive]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={() => setTapRightMode((v) => !v)}
          style={[styles.modeChip, tapRightMode && styles.modeChipActive]}
        >
          <Text style={[styles.modeChipText, tapRightMode && styles.modeChipTextActive]}>
            {tapRightMode ? "Toque direito" : "Toque esquerdo"}
          </Text>
        </Pressable>
      </View>

      {monitors.length > 1 && (
        <View style={styles.monitorsRow}>
          {monitors.map((m) => {
            const active = m.index === activeMonitor;
            return (
              <Pressable
                key={m.index}
                onPress={() => onSelectMonitor(m.index)}
                style={[styles.monitorChip, active && styles.monitorChipActive]}
              >
                <Text style={[styles.monitorText, active && styles.monitorTextActive]}>
                  Tela {m.index}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space[12],
  },
  screenFrame: {
    width: "100%",
    aspectRatio: 16 / 9,
    backgroundColor: colors.paper2,
    borderRadius: radius[12],
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.rule2,
  },
  touchArea: {
    flex: 1,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  cursorDot: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.paper,
  },
  waiting: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space[8],
    padding: space[16],
  },
  waitingText: {
    ...typeScale.bodyMedium,
    color: colors.muted,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[8],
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
  railBtn: {
    minHeight: 40,
    paddingHorizontal: space[12],
    borderRadius: radius[8],
    alignItems: "center",
    justifyContent: "center",
  },
  railBtnActive: {
    backgroundColor: colors.paper3,
  },
  railText: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  railTextActive: {
    color: colors.ink,
  },
  modeChip: {
    minHeight: 48,
    paddingHorizontal: space[16],
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule,
    alignItems: "center",
    justifyContent: "center",
  },
  modeChipActive: {
    backgroundColor: colors.accentTint,
    borderColor: colors.accent,
  },
  modeChipText: {
    ...typeScale.labelLarge,
    color: colors.ink2,
  },
  modeChipTextActive: {
    color: colors.accent,
  },
  monitorsRow: {
    flexDirection: "row",
    gap: space[8],
  },
  monitorChip: {
    minHeight: 40,
    paddingHorizontal: space[16],
    borderRadius: radius[8],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule,
    alignItems: "center",
    justifyContent: "center",
  },
  monitorChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentTint,
  },
  monitorText: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  monitorTextActive: {
    color: colors.accent,
  },
});
