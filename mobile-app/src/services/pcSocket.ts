import { ConnectionState, MonitorInfo, PcDevice } from "./types";

export interface SocketCallbacks {
  onStateChange: (state: ConnectionState, message?: string) => void;
  onFrame: (dataUri: string) => void;
  onCursor: (x: number, y: number, monitor: number) => void;
  onMonitors: (monitors: MonitorInfo[]) => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer, byteOffset = 0): string {
  const bytes = new Uint8Array(buffer, byteOffset);
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let result = "";
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    result += chars[(triple >> 18) & 63];
    result += chars[(triple >> 12) & 63];
    result += i + 1 < len ? chars[(triple >> 6) & 63] : "=";
    result += i + 2 < len ? chars[triple & 63] : "=";
  }
  return result;
}

export class PcSocketClient {
  private ws: WebSocket | null = null;
  private callbacks: SocketCallbacks;
  private pin = "";
  private moveQueue = { dx: 0, dy: 0 };
  private moveTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectedOnce = false;

  constructor(callbacks: SocketCallbacks) {
    this.callbacks = callbacks;
  }

  connect(device: PcDevice, pin: string): void {
    this.disconnect();
    this.pin = pin.trim();
    this.connectedOnce = false;
    this.callbacks.onStateChange("connecting");

    const url = `ws://${device.ip}:${device.port}/ws`;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    this.connectTimer = setTimeout(() => {
      if (!this.connectedOnce && this.ws === ws) {
        try {
          ws.close();
        } catch {
          // Ignora
        }
        this.callbacks.onStateChange(
          "error",
          `Tempo esgotado em ${device.ip}:${device.port}. Libere a porta 8765 no Firewall do Windows e confirme que ambos estão no mesmo Wi-Fi.`
        );
      }
    }, 6500);

    ws.onopen = () => {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.connectedOnce = true;
      this.callbacks.onStateChange("authenticating");
      if (this.pin) {
        this.sendJson({ type: "auth", pin: this.pin });
      }
      this.startMoveFlush();
    };

    ws.onmessage = (event) => {
      if (typeof event.data === "string") {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "hello") {
            if (Array.isArray(msg.monitors)) {
              this.callbacks.onMonitors(msg.monitors);
            }
            if (msg.authenticated) {
              this.callbacks.onStateChange("connected");
            } else if (this.pin) {
              this.sendJson({ type: "auth", pin: this.pin });
            } else {
              this.callbacks.onStateChange("error", "Este PC exige PIN de pareamento.");
            }
          } else if (msg.type === "auth_ok") {
            if (Array.isArray(msg.monitors)) {
              this.callbacks.onMonitors(msg.monitors);
            }
            this.callbacks.onStateChange("connected");
          } else if (msg.type === "auth_error") {
            this.callbacks.onStateChange("error", msg.message || "PIN incorreto.");
          } else if (msg.type === "cursor") {
            this.callbacks.onCursor(msg.x, msg.y, msg.monitor ?? 1);
          }
        } catch {
          // Ignora payloads malformados
        }
        return;
      }

      if (event.data instanceof ArrayBuffer) {
        const view = new Uint8Array(event.data);
        if (view.length > 2 && view[0] === 0x01) {
          const b64 = arrayBufferToBase64(event.data, 1);
          this.callbacks.onFrame(`data:image/jpeg;base64,${b64}`);
        }
      }
    };

    ws.onerror = () => {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.callbacks.onStateChange(
        "error",
        `Não foi possível conectar a ${device.ip}:${device.port}. Verifique o Firewall do Windows (porta 8765) e se celular e PC estão no mesmo Wi-Fi.`
      );
    };

    ws.onclose = () => {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.stopMoveFlush();
      if (this.connectedOnce) {
        this.callbacks.onStateChange("disconnected", "Conexão encerrada pelo PC.");
      }
    };
  }

  disconnect(): void {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    this.stopMoveFlush();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignora
      }
      this.ws = null;
    }
  }

  private startMoveFlush(): void {
    this.stopMoveFlush();
    this.moveTimer = setInterval(() => {
      if (this.moveQueue.dx !== 0 || this.moveQueue.dy !== 0) {
        const dx = this.moveQueue.dx;
        const dy = this.moveQueue.dy;
        this.moveQueue.dx = 0;
        this.moveQueue.dy = 0;
        this.sendJson({ type: "move", dx, dy });
      }
    }, 16);
  }

  private stopMoveFlush(): void {
    if (this.moveTimer) {
      clearInterval(this.moveTimer);
      this.moveTimer = null;
    }
    this.moveQueue = { dx: 0, dy: 0 };
  }

  sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  queueMove(dx: number, dy: number): void {
    this.moveQueue.dx += dx;
    this.moveQueue.dy += dy;
  }

  click(button: "left" | "right" | "middle" = "left", count = 1): void {
    this.sendJson({ type: "click", button, count });
  }

  absClick(x: number, y: number, button: "left" | "right" = "left", count = 1): void {
    this.sendJson({ type: "abs_click", x, y, button, count });
  }

  absMove(x: number, y: number): void {
    this.sendJson({ type: "abs_move", x, y });
  }

  scroll(dx: number, dy: number): void {
    this.sendJson({ type: "scroll", dx, dy });
  }

  sendText(text: string): void {
    this.sendJson({ type: "text", text });
  }

  sendKey(key: string): void {
    this.sendJson({ type: "key", key });
  }

  setScreenStream(
    enabled: boolean,
    opts?: { monitor?: number; fps?: number; quality?: number; width?: number }
  ): void {
    this.sendJson({
      type: "screen",
      enabled,
      monitor: opts?.monitor ?? 1,
      fps: opts?.fps ?? 15,
      quality: opts?.quality ?? 55,
      width: opts?.width ?? 960,
    });
  }
}
