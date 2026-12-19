import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { HugeIcon } from "../components/HugeIcon";
import { PcCard } from "../components/PcCard";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  fetchPortalDevices,
  loadSavedDevices,
  loadSettings,
  probePcInfo,
  saveSettings,
  upsertSavedDevice,
} from "../services/discovery";
import { PcDevice } from "../services/types";
import { APP_VERSION, AppUpdateInfo, checkAppUpdate } from "../services/updater";
import { colors, radius, space, typeScale } from "../theme/tokens";

interface DevicesScreenProps {
  onConnect: (device: PcDevice, pin: string) => void;
  onOpenScanner: () => void;
}

export function DevicesScreen({ onConnect, onOpenScanner }: DevicesScreenProps) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [devices, setDevices] = useState<PcDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIp, setManualIp] = useState("");
  const [manualPort, setManualPort] = useState("8765");
  const [manualPin, setManualPin] = useState("");
  const [pinTarget, setPinTarget] = useState<PcDevice | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);

  const refreshDevices = useCallback(async (activeSettings: AppSettings) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [portalList, savedList] = await Promise.all([
        fetchPortalDevices(activeSettings.portalUrl, activeSettings.room),
        loadSavedDevices(),
      ]);

      // Testa em paralelo se PCs salvos estão respondendo diretamente na LAN
      const probedSaved = await Promise.all(
        savedList.map(async (item) => {
          const live = await probePcInfo(item.ip, item.port, 1200);
          return live ? { ...live, pin: item.pin } : { ...item, online: false };
        })
      );

      const merged = new Map<string, PcDevice>();
      for (const dev of probedSaved) {
        merged.set(`${dev.ip}:${dev.port}`, dev);
      }
      for (const dev of portalList) {
        const key = `${dev.ip}:${dev.port}`;
        const prev = merged.get(key);
        merged.set(key, { ...dev, pin: prev?.pin });
      }

      const sorted = Array.from(merged.values()).sort(
        (a, b) => Number(b.online) - Number(a.online)
      );
      setDevices(sorted);
    } catch {
      setErrorMsg("Não foi possível atualizar a listagem agora.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings().then((loaded) => {
      setSettings(loaded);
      refreshDevices(loaded);
    });
    checkAppUpdate().then((info) => {
      if (info?.hasUpdate) setUpdateInfo(info);
    });
  }, [refreshDevices]);

  const handleRoomSave = async () => {
    await saveSettings(settings);
    refreshDevices(settings);
  };

  const handleSelectDevice = (device: PcDevice) => {
    if (device.pinRequired && !device.pin) {
      setPinTarget(device);
      setPinInput("");
      return;
    }
    onConnect(device, device.pin || "");
  };

  const handleConfirmPin = async () => {
    if (!pinTarget) return;
    const withPin = { ...pinTarget, pin: pinInput.trim() };
    await upsertSavedDevice(withPin);
    setPinTarget(null);
    onConnect(withPin, pinInput.trim());
  };

  const handleManualConnect = async () => {
    const ip = manualIp.trim();
    const port = Number(manualPort.trim() || 8765);
    if (!ip) {
      setErrorMsg("Informe o IP local exibido no agente do PC.");
      return;
    }
    setErrorMsg(null);
    const live = await probePcInfo(ip, port, 2000);
    const device: PcDevice = live ?? {
      id: `${ip}:${port}`,
      name: ip,
      os: "PC na rede",
      ip,
      port,
      width: 1920,
      height: 1080,
      online: true,
      source: "lan",
      pin: manualPin.trim(),
    };
    device.pin = manualPin.trim();
    await upsertSavedDevice(device);
    onConnect(device, manualPin.trim());
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => refreshDevices(settings)}
            tintColor={colors.accent}
          />
        }
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>MouseWifi</Text>
            <Text style={styles.subtitle}>Escolha um PC na sua rede para controlar</Text>
          </View>

          <Pressable
            onPress={onOpenScanner}
            style={({ pressed }) => [styles.primaryPill, pressed && styles.pressed]}
            accessibilityLabel="Escanear QR Code do PC"
          >
            <HugeIcon name="qr-scan" size={20} color={colors.accentInk} />
            <Text style={styles.primaryPillText}>Ler QR</Text>
          </Pressable>
        </View>

        <View style={styles.roomBar}>
          <View style={styles.roomField}>
            <Text style={styles.fieldLabel}>Sala de listagem</Text>
            <TextInput
              value={settings.room}
              onChangeText={(room) => setSettings((s) => ({ ...s, room }))}
              placeholder="minha-rede"
              placeholderTextColor={colors.muted}
              style={styles.input}
              autoCapitalize="none"
            />
          </View>
          <Pressable
            onPress={handleRoomSave}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            accessibilityLabel="Atualizar listagem de PCs"
          >
            <HugeIcon name="reload" size={20} color={colors.ink} />
          </Pressable>
        </View>

        {updateInfo?.hasUpdate && (
          <View style={styles.updateBanner}>
            <View style={styles.updateTextCol}>
              <Text style={styles.updateTitle}>Nova versão v{updateInfo.latestVersion} disponível</Text>
              <Text style={styles.updateSub}>Atualize o app com 1 toque pelo GitHub Releases</Text>
            </View>
            <Pressable
              onPress={() => Linking.openURL(updateInfo.apkUrl)}
              style={({ pressed }) => [styles.primaryPill, pressed && styles.pressed]}
            >
              <HugeIcon name="download" size={16} color={colors.accentInk} />
              <Text style={styles.primaryPillText}>Atualizar</Text>
            </Pressable>
          </View>
        )}

        {errorMsg && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Computadores encontrados</Text>
          <Text style={styles.countText}>{devices.length}</Text>
        </View>

        {loading && devices.length === 0 ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.emptyTitle}>Procurando PCs na sala…</Text>
          </View>
        ) : devices.length === 0 ? (
          <View style={styles.emptyBox}>
            <HugeIcon name="wifi" size={24} color={colors.muted} />
            <Text style={styles.emptyTitle}>Nenhum PC listado ainda</Text>
            <Text style={styles.emptyDesc}>
              Abra o MouseWifi Agent no computador e escaneie o QR Code ou conecte pelo IP local.
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {devices.map((device) => (
              <PcCard key={`${device.ip}:${device.port}`} device={device} onSelect={handleSelectDevice} />
            ))}
          </View>
        )}

        {pinTarget && (
          <View style={styles.manualCard}>
            <Text style={styles.manualTitle}>PIN para {pinTarget.name}</Text>
            <TextInput
              value={pinInput}
              onChangeText={setPinInput}
              placeholder="Digite os 4 dígitos exibidos no PC"
              placeholderTextColor={colors.muted}
              keyboardType="number-pad"
              maxLength={8}
              style={styles.input}
            />
            <View style={styles.rowActions}>
              <Pressable onPress={() => setPinTarget(null)} style={styles.outlineBtn}>
                <Text style={styles.outlineBtnText}>Cancelar</Text>
              </Pressable>
              <Pressable onPress={handleConfirmPin} style={styles.primaryBtn}>
                <Text style={styles.primaryPillText}>Entrar</Text>
              </Pressable>
            </View>
          </View>
        )}

        <Pressable
          onPress={() => setManualOpen((v) => !v)}
          style={styles.toggleManual}
        >
          <HugeIcon name="add-circle" size={20} color={colors.ink2} />
          <Text style={styles.toggleManualText}>
            {manualOpen ? "Ocultar conexão manual" : "Conectar por IP local"}
          </Text>
        </Pressable>

        {manualOpen && (
          <View style={styles.manualCard}>
            <TextInput
              value={manualIp}
              onChangeText={setManualIp}
              placeholder="IP local do PC (ex: 192.168.1.42)"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              style={styles.input}
            />
            <View style={styles.rowActions}>
              <TextInput
                value={manualPort}
                onChangeText={setManualPort}
                placeholder="8765"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                style={[styles.input, styles.halfInput]}
              />
              <TextInput
                value={manualPin}
                onChangeText={setManualPin}
                placeholder="PIN"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                style={[styles.input, styles.halfInput]}
              />
            </View>
            <Pressable
              onPress={handleManualConnect}
              style={({ pressed }) => [styles.primaryBtnFull, pressed && styles.pressed]}
            >
              <Text style={styles.primaryPillText}>Conectar ao PC</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.versionFoot}>
          <Text style={styles.versionText}>MouseWifi v{APP_VERSION}</Text>
          <Pressable
            onPress={() =>
              checkAppUpdate().then((info) => {
                if (info?.hasUpdate) {
                  setUpdateInfo(info);
                } else {
                  setErrorMsg(null);
                }
              })
            }
          >
            <Text style={styles.checkUpdateText}>Verificar atualização</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  container: {
    padding: space[16],
    gap: space[24],
    paddingBottom: space[48],
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[12],
  },
  title: {
    ...typeScale.headlineLarge,
    color: colors.ink,
  },
  subtitle: {
    ...typeScale.bodyMedium,
    color: colors.muted,
    marginTop: space[4],
  },
  primaryPill: {
    height: 48,
    paddingHorizontal: space[20],
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    flexDirection: "row",
    alignItems: "center",
    gap: space[8],
  },
  primaryPillText: {
    ...typeScale.labelLarge,
    color: colors.accentInk,
  },
  pressed: {
    transform: [{ scale: 0.97 }],
  },
  roomBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space[8],
  },
  roomField: {
    flex: 1,
    gap: space[6],
  },
  fieldLabel: {
    ...typeScale.labelMedium,
    color: colors.muted,
  },
  input: {
    height: 56,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule2,
    paddingHorizontal: space[16],
    color: colors.ink,
    ...typeScale.bodyLarge,
  },
  secondaryBtn: {
    width: 56,
    height: 56,
    borderRadius: radius[12],
    backgroundColor: colors.paper2,
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    ...typeScale.titleLarge,
    color: colors.ink,
  },
  countText: {
    ...typeScale.titleMedium,
    color: colors.accent,
    fontVariant: ["tabular-nums"],
  },
  list: {
    gap: space[12],
  },
  emptyBox: {
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    borderWidth: 1,
    borderColor: colors.rule,
    padding: space[24],
    alignItems: "center",
    gap: space[8],
  },
  emptyTitle: {
    ...typeScale.titleMedium,
    color: colors.ink,
  },
  emptyDesc: {
    ...typeScale.bodyMedium,
    color: colors.muted,
    textAlign: "center",
  },
  errorBox: {
    backgroundColor: colors.dangerTint,
    borderRadius: radius[12],
    padding: space[16],
  },
  errorText: {
    ...typeScale.bodyMedium,
    color: colors.danger,
  },
  toggleManual: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: space[8],
  },
  toggleManualText: {
    ...typeScale.labelLarge,
    color: colors.ink2,
  },
  manualCard: {
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    borderWidth: 1,
    borderColor: colors.rule2,
    padding: space[16],
    gap: space[12],
  },
  manualTitle: {
    ...typeScale.titleMedium,
    color: colors.ink,
  },
  rowActions: {
    flexDirection: "row",
    gap: space[8],
  },
  halfInput: {
    flex: 1,
  },
  outlineBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.rule2,
    alignItems: "center",
    justifyContent: "center",
  },
  outlineBtnText: {
    ...typeScale.labelLarge,
    color: colors.ink,
  },
  primaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnFull: {
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  updateBanner: {
    backgroundColor: colors.paper2,
    borderRadius: radius[16],
    borderWidth: 1,
    borderColor: colors.accent,
    padding: space[16],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[12],
  },
  updateTextCol: {
    flex: 1,
    gap: space[2],
  },
  updateTitle: {
    ...typeScale.titleSmall,
    color: colors.ink,
  },
  updateSub: {
    ...typeScale.bodySmall,
    color: colors.muted,
  },
  versionFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: space[8],
  },
  versionText: {
    ...typeScale.bodySmall,
    color: colors.muted,
  },
  checkUpdateText: {
    ...typeScale.labelMedium,
    color: colors.ink2,
  },
});
