import AsyncStorage from "@react-native-async-storage/async-storage";
import { PcDevice } from "./types";

const SAVED_DEVICES_KEY = "@mousewifi/saved-devices";
const SETTINGS_KEY = "@mousewifi/settings";

export interface AppSettings {
  portalUrl: string;
  room: string;
  sensitivity: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  portalUrl: "https://mousewifi.vercel.app",
  room: "minha-rede",
  sensitivity: 1.6,
};

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export async function loadSavedDevices(): Promise<PcDevice[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_DEVICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PcDevice[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function upsertSavedDevice(device: PcDevice): Promise<PcDevice[]> {
  const existing = await loadSavedDevices();
  const filtered = existing.filter(
    (d) => !(d.id === device.id || (d.ip === device.ip && d.port === device.port))
  );
  const next: PcDevice[] = [{ ...device, source: "saved" }, ...filtered].slice(0, 12);
  await AsyncStorage.setItem(SAVED_DEVICES_KEY, JSON.stringify(next));
  return next;
}

export async function probePcInfo(ip: string, port: number, timeoutMs = 1800): Promise<PcDevice | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/api/info`, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      id: data.id || `${ip}:${port}`,
      name: data.name || ip,
      os: data.os || "Desktop",
      ip: data.ip || ip,
      port: Number(data.port || port),
      width: Number(data.width || 1920),
      height: Number(data.height || 1080),
      monitors: Number(data.monitors || 1),
      room: data.room,
      pinRequired: Boolean(data.pinRequired),
      online: true,
      source: "lan",
      lastSeen: Date.now(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPortalDevices(portalUrl: string, room: string): Promise<PcDevice[]> {
  if (!portalUrl || !room) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const url = `${portalUrl.replace(/\/$/, "")}/api/devices?room=${encodeURIComponent(room)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const json = await res.json();
    const list = Array.isArray(json.devices) ? json.devices : [];
    return list.map((d: Record<string, unknown>) => ({
      id: String(d.id || `${d.ip}:${d.port}`),
      name: String(d.name || d.ip),
      os: String(d.os || "Desktop"),
      ip: String(d.ip),
      port: Number(d.port || 8765),
      width: Number(d.width || 1920),
      height: Number(d.height || 1080),
      monitors: Number(d.monitors || 1),
      room: String(d.room || room),
      pinRequired: Boolean(d.pinRequired),
      online: true,
      source: "portal" as const,
      lastSeen: Number(d.lastSeen || Date.now()),
    }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function parseQueryParams(query: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!query) return out;
  const pairs = query.split("&");
  for (const pair of pairs) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawVal = eq === -1 ? "" : pair.slice(eq + 1);
    const safeDecode = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, " "));
      } catch {
        return s;
      }
    };
    out[safeDecode(rawKey)] = safeDecode(rawVal);
  }
  return out;
}

export function parsePairingUri(uri: string): {
  host: string;
  port: number;
  pin: string;
  name: string;
  room: string;
} | null {
  try {
    const trimmed = uri.trim();
    if (!trimmed.toLowerCase().startsWith("mousewifi://")) return null;
    const queryIndex = trimmed.indexOf("?");
    if (queryIndex === -1) return null;
    const params = parseQueryParams(trimmed.slice(queryIndex + 1));
    const host = (params.host || "").trim();
    if (!host) return null;
    return {
      host,
      port: Number(params.port || 8765) || 8765,
      pin: (params.pin || "").trim(),
      name: (params.name || host).trim(),
      room: (params.room || "minha-rede").trim(),
    };
  } catch {
    return null;
  }
}
