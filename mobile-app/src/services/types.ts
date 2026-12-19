export interface MonitorInfo {
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PcDevice {
  id: string;
  name: string;
  os: string;
  ip: string;
  port: number;
  width: number;
  height: number;
  monitors?: number;
  room?: string;
  pinRequired?: boolean;
  pin?: string;
  online: boolean;
  source: "portal" | "lan" | "saved";
  lastSeen?: number;
}

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "authenticating"
  | "connected"
  | "error";
