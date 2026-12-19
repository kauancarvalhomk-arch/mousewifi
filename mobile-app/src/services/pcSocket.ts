import { ConnectionState, MonitorInfo, PcDevice } from "./types";

export interface SocketCallbacks {
  onStateChange: (state: ConnectionState, message?: string) => void;
  onFrame: (dataUri: string) => void;
  onCursor: (x: number, y: number, monitor: number) => void;
  onMonitors: (monitors: MonitorInfo[]) => void;
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * Converte bytes JPEG para base64 em blocos grandes (muito mais rápido que concatenação byte a byte).
 */
function bytesToBase64Fast(bytes: Uint8Array): string {
  const nativeBtoa = (globalThis as unknown as { btoa?: (s: string) => string }).btoa;
  if (typeof nativeBtoa === "function") {
    const CHUNK = 8192;
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
      parts.push(String.fromCharCode.apply(null, slice as unknown as number[]));
    }
    return nativeBtoa(parts.join(""));
  }

  const out: string[] = [];
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out.push(
      B64_CHARS[(triple >> 18) & 63],
      B64_CHARS[(triple >> 12) & 63],
      i + 1 < len ? B64_CHARS[(triple >> 6) & 63] : "=",
      i + 2 < len ? B64_CHARS[triple & 63] : "="
    );
  }
  return out.join("");
}

function packInt16Pair(opcode: number, dx: number, dy: number): Uint8Array {
  const buf = new ArrayBuffer(5);
  const view = new DataView(buf);
  const clamp = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 10)));
  view.setUint8(0, opcode);
  view.setInt16(1, clamp(dx), false);
  view.setInt16(3, clamp(dy), false);
  return new Uint8Array(buf);
}

export class PcSocketClient {
  private ws: WebSocket | null = null;
  private screenWs: WebSocket | null = null;
  private callbacks: SocketCallbacks;
  private device: PcDevice | null = null;
  private pin = "";
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectedOnce = false;

  // Envio imediato com coalescência mínima de 7 ms (sem setInterval)
  private pendingDx = 0;
  private pendingDy = 0;
  private lastMoveSentAt = 0;
  private moveFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFrameHandledAt = 0;

  constructor(callbacks: SocketCallbacks) {
    this.callbacks = callbacks;
  }

  connect(device: PcDevice, pin: string): void {
    this.disconnect();
    this.device = device;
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

      // Compatibilidade se um agente antigo enviar frames 0x01 no canal principal
      if (event.data instanceof ArrayBuffer) {
        const view = new Uint8Array(event.data);
        if (view.length > 2 && view[0] === 0x01) {
          this.handleJpegFrame(view.subarray(1));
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
      this.closeScreenSocket();
      this.clearMoveBuffer();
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
    this.closeScreenSocket();
    this.clearMoveBuffer();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignora
      }
      this.ws = null;
    }
  }

  private clearMoveBuffer(): void {
    if (this.moveFlushTimer) {
      clearTimeout(this.moveFlushTimer);
      this.moveFlushTimer = null;
    }
    this.pendingDx = 0;
    this.pendingDy = 0;
  }

  private flushMoveNow(): void {
    if (this.moveFlushTimer) {
      clearTimeout(this.moveFlushTimer);
      this.moveFlushTimer = null;
    }
    const dx = this.pendingDx;
    const dy = this.pendingDy;
    this.pendingDx = 0;
    this.pendingDy = 0;
    if (dx === 0 && dy === 0) return;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.lastMoveSentAt = Date.now();
      this.ws.send(packInt16Pair(0x10, dx, dy));
    }
  }

  sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  queueMove(dx: number, dy: number): void {
    this.pendingDx += dx;
    this.pendingDy += dy;
    const elapsed = Date.now() - this.lastMoveSentAt;
    if (elapsed >= 7) {
      this.flushMoveNow();
    } else if (!this.moveFlushTimer) {
      this.moveFlushTimer = setTimeout(() => this.flushMoveNow(), 7 - elapsed);
    }
  }

  click(button: "left" | "right" | "middle" = "left", count = 1): void {
    this.flushMoveNow();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const btnId = button === "right" ? 1 : button === "middle" ? 2 : 0;
      this.ws.send(new Uint8Array([0x12, btnId, count]));
    }
  }

  absClick(x: number, y: number, button: "left" | "right" = "left", count = 1): void {
    this.sendJson({ type: "abs_click", x, y, button, count });
  }

  absMove(x: number, y: number): void {
    this.sendJson({ type: "abs_move", x, y });
  }

  scroll(dx: number, dy: number): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(packInt16Pair(0x11, dx, dy));
    }
  }

  sendText(text: string): void {
    this.sendJson({ type: "text", text });
  }

  sendKey(key: string): void {
    this.sendJson({ type: "key", key });
  }

  private handleJpegFrame(jpegBytes: Uint8Array): void {
    const now = Date.now();
    // Evita enfileirar decodificação se o último frame acabou de ser processado (< 45 ms)
    if (now - this.lastFrameHandledAt < 45) return;
    this.lastFrameHandledAt = now;
    const b64 = bytesToBase64Fast(jpegBytes);
    this.callbacks.onFrame(`data:image/jpeg;base64,${b64}`);
  }

  private closeScreenSocket(): void {
    if (this.screenWs) {
      try {
        this.screenWs.close();
      } catch {
        // Ignora
      }
      this.screenWs = null;
    }
  }

  setScreenStream(
    enabled: boolean,
    opts?: { monitor?: number; fps?: number; quality?: number; width?: number }
  ): void {
    if (!enabled) {
      this.closeScreenSocket();
      // Garante desligar também caso o agente antigo esteja usando o canal principal
      this.sendJson({ type: "screen", enabled: false });
      return;
    }

    if (!this.device) return;
    const cfg = {
      type: "config",
      enabled: true,
      monitor: opts?.monitor ?? 1,
      fps: opts?.fps ?? 14,
      quality: opts?.quality ?? 50,
      width: opts?.width ?? 760,
    };

    if (this.screenWs && this.screenWs.readyState === WebSocket.OPEN) {
      this.screenWs.send(JSON.stringify(cfg));
      return;
    }

    this.closeScreenSocket();
    const sws = new WebSocket(`ws://${this.device.ip}:${this.device.port}/ws/screen`);
    sws.binaryType = "arraybuffer";
    this.screenWs = sws;

    sws.onopen = () => {
      sws.send(JSON.stringify({ type: "auth", pin: this.pin }));
    };

    sws.onmessage = (event) => {
      if (typeof event.data === "string") {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "auth_ok") {
            sws.send(JSON.stringify(cfg));
          }
        } catch {
          // Ignora
        }
        return;
      }

      if (event.data instanceof ArrayBuffer) {
        const bytes = new Uint8Array(event.data);
        if (bytes.length > 8 && bytes[0] === 0x02) {
          const dv = new DataView(event.data);
          const cx = dv.getUint16(1, false) / 65535;
          const cy = dv.getUint16(3, false) / 65535;
          const mon = dv.getUint8(5);
          this.callbacks.onCursor(cx, cy, mon);
          this.handleJpegFrame(bytes.subarray(6));
        }
      }
    };

    sws.onerror = () => {
      // Fallback automático para agentes v0.1/v0.2.0 que ainda não têm /ws/screen
      this.closeScreenSocket();
      this.sendJson({
        type: "screen",
        enabled: true,
        monitor: cfg.monitor,
        fps: cfg.fps,
        quality: cfg.quality,
        width: cfg.width,
      });
    };
  }
}
