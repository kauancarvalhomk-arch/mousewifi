import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { PcDevice } from "../services/types";
import { colors, radius, space, typeScale } from "../theme/tokens";
import { HugeIcon } from "./HugeIcon";

interface PcCardProps {
  device: PcDevice;
  onSelect: (device: PcDevice) => void;
}

export function PcCard({ device, onSelect }: PcCardProps) {
  return (
    <Pressable
      onPress={() => onSelect(device)}
      style={({ pressed }) => [styles.tray, pressed && styles.trayPressed]}
      accessibilityRole="button"
      accessibilityLabel={`Conectar ao PC ${device.name}`}
    >
      <View style={styles.innerCard}>
        <View style={styles.topRow}>
          <View style={styles.identity}>
            <View style={[styles.iconBox, device.online && styles.iconBoxOnline]}>
              <HugeIcon
                name={device.monitors && device.monitors > 1 ? "monitor" : "laptop"}
                size={20}
                color={device.online ? colors.accent : colors.muted}
              />
            </View>
            <View style={styles.titleBlock}>
              <Text style={styles.name} numberOfLines={1}>
                {device.name}
              </Text>
              <Text style={styles.os} numberOfLines={1}>
                {device.os}
              </Text>
            </View>
          </View>

          <View style={[styles.statusChip, device.online && styles.statusChipOnline]}>
            <Text style={[styles.statusText, device.online && styles.statusTextOnline]}>
              {device.online ? "Online" : "Salvo"}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.footerRow}>
        <View style={styles.metaGroup}>
          <Text style={styles.metaValue}>
            {device.ip}:{device.port}
          </Text>
          <Text style={styles.metaSecondary}>
            {device.width} × {device.height} px
          </Text>
        </View>
        <View style={styles.connectCue}>
          <Text style={styles.connectLabel}>Conectar</Text>
          <HugeIcon name="arrow-right" size={16} color={colors.accent} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tray: {
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    padding: space[8],
    borderWidth: 1,
    borderColor: colors.rule,
    gap: space[8],
  },
  trayPressed: {
    transform: [{ scale: 0.98 }],
    borderColor: colors.rule2,
  },
  innerCard: {
    backgroundColor: colors.paper3,
    borderRadius: radius[12],
    padding: space[16],
    borderTopWidth: 1,
    borderTopColor: colors.topLight,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[12],
  },
  identity: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[12],
    flex: 1,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: radius[8],
    backgroundColor: colors.paper2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.rule,
  },
  iconBoxOnline: {
    backgroundColor: colors.accentTint,
    borderColor: colors.accent,
  },
  titleBlock: {
    flex: 1,
    gap: space[2],
  },
  name: {
    ...typeScale.titleMedium,
    color: colors.ink,
  },
  os: {
    ...typeScale.bodySmall,
    color: colors.muted,
  },
  statusChip: {
    height: 32,
    paddingHorizontal: space[12],
    borderRadius: radius[8],
    backgroundColor: colors.paper2,
    justifyContent: "center",
  },
  statusChipOnline: {
    backgroundColor: colors.accentTint,
  },
  statusText: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  statusTextOnline: {
    color: colors.accent,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space[8],
    paddingVertical: space[4],
  },
  metaGroup: {
    gap: space[2],
  },
  metaValue: {
    ...typeScale.bodyMedium,
    color: colors.ink2,
    fontVariant: ["tabular-nums"],
  },
  metaSecondary: {
    ...typeScale.bodySmall,
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
  connectCue: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[4],
    minHeight: 40,
    paddingHorizontal: space[8],
  },
  connectLabel: {
    ...typeScale.labelLarge,
    color: colors.accent,
  },
});
