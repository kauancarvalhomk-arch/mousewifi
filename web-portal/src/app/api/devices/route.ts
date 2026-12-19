import { NextRequest, NextResponse } from "next/server";

export interface RegisteredDevice {
  id: string;
  name: string;
  os: string;
  ip: string;
  port: number;
  width: number;
  height: number;
  monitors: number;
  room: string;
  pinRequired: boolean;
  version: string;
  lastSeen: number;
}

const TTL_MS = 65_000;

// Registro em memória quente (para persistência multi-região, basta adicionar UPSTASH_REDIS_REST_URL)
const globalStore = globalThis as unknown as {
  __mousewifiDevices?: Map<string, Map<string, RegisteredDevice>>;
};

function getStore(): Map<string, Map<string, RegisteredDevice>> {
  if (!globalStore.__mousewifiDevices) {
    globalStore.__mousewifiDevices = new Map();
  }
  return globalStore.__mousewifiDevices;
}

function sanitizeRoom(room: string | null | undefined): string {
  const clean = (room ?? "minha-rede")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "")
    .slice(0, 40);
  return clean || "minha-rede";
}

function pruneRoom(roomMap: Map<string, RegisteredDevice>): RegisteredDevice[] {
  const now = Date.now();
  const active: RegisteredDevice[] = [];
  for (const [id, dev] of roomMap.entries()) {
    if (now - dev.lastSeen > TTL_MS) {
      roomMap.delete(id);
    } else {
      active.push(dev);
    }
  }
  return active.sort((a, b) => b.lastSeen - a.lastSeen);
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const room = sanitizeRoom(req.nextUrl.searchParams.get("room"));
  const store = getStore();
  const roomMap = store.get(room) ?? new Map<string, RegisteredDevice>();
  const devices = pruneRoom(roomMap);

  return NextResponse.json(
    {
      room,
      count: devices.length,
      devices,
      updatedAt: Date.now(),
    },
    { headers: CORS_HEADERS }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const room = sanitizeRoom(body.room);
    const id = String(body.id ?? "").trim().slice(0, 48);
    const ip = String(body.ip ?? "").trim().slice(0, 64);

    if (!id || !ip) {
      return NextResponse.json(
        { error: "Campos obrigatórios ausentes: id e ip." },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const device: RegisteredDevice = {
      id,
      name: String(body.name ?? ip).trim().slice(0, 60),
      os: String(body.os ?? "Desktop").trim().slice(0, 60),
      ip,
      port: Number(body.port ?? 8765) || 8765,
      width: Number(body.width ?? 1920) || 1920,
      height: Number(body.height ?? 1080) || 1080,
      monitors: Number(body.monitors ?? 1) || 1,
      room,
      pinRequired: Boolean(body.pinRequired ?? true),
      version: String(body.version ?? "0.1.0").slice(0, 20),
      lastSeen: Date.now(),
    };

    const store = getStore();
    if (!store.has(room)) {
      store.set(room, new Map());
    }
    store.get(room)!.set(id, device);

    return NextResponse.json({ ok: true, device }, { headers: CORS_HEADERS });
  } catch {
    return NextResponse.json(
      { error: "JSON inválido no corpo da requisição." },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const room = sanitizeRoom(req.nextUrl.searchParams.get("room"));
  const id = (req.nextUrl.searchParams.get("id") ?? "").trim();

  if (id) {
    const store = getStore();
    store.get(room)?.delete(id);
  }

  return NextResponse.json({ ok: true }, { headers: CORS_HEADERS });
}
