"""Servidor principal do MouseWifi PC Agent (FastAPI + WebSocket + Tela ao Vivo)."""

from __future__ import annotations

import argparse
import asyncio
import io
import json
import os
import platform
import secrets
import socket
import sys
import time
import urllib.parse
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

import qrcode
import uvicorn
from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from . import __version__
from .discovery import (
    LanDiscoveryResponder,
    MdnsAdvertiser,
    get_local_ip,
    portal_heartbeat_loop,
)
from .input_ctrl import InputController
from .screen_stream import ScreenStreamer
from .tray import start_tray

CONFIG_DIR = Path.home() / ".mousewifi"
CONFIG_FILE = CONFIG_DIR / "config.json"


def load_or_create_config(
    pin_override: Optional[str] = None,
    room_override: Optional[str] = None,
    name_override: Optional[str] = None,
    portal_override: Optional[str] = None,
) -> dict:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    cfg: dict = {}
    if CONFIG_FILE.exists():
        try:
            cfg = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        except Exception:
            cfg = {}

    if not cfg.get("device_id"):
        cfg["device_id"] = secrets.token_hex(6)
    if not cfg.get("pin"):
        cfg["pin"] = f"{secrets.randbelow(9000) + 1000}"
    if not cfg.get("room"):
        cfg["room"] = "minha-rede"
    if not cfg.get("name"):
        cfg["name"] = socket.gethostname()
    if "portal_url" not in cfg:
        cfg["portal_url"] = os.environ.get("MOUSEWIFI_PORTAL_URL", "")

    if pin_override:
        cfg["pin"] = pin_override.strip()
    if room_override:
        cfg["room"] = room_override.strip()
    if name_override:
        cfg["name"] = name_override.strip()
    if portal_override is not None:
        cfg["portal_url"] = portal_override.strip()

    CONFIG_FILE.write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    return cfg


def build_pairing_uri(host: str, port: int, pin: str, name: str, room: str) -> str:
    params = urllib.parse.urlencode(
        {"host": host, "port": str(port), "pin": pin, "name": name, "room": room}
    )
    return f"mousewifi://connect?{params}"


def create_app(config: dict, port: int) -> FastAPI:
    controller = InputController()
    streamer = ScreenStreamer()
    local_ip = get_local_ip()
    os_name = f"{platform.system()} {platform.release()}".strip()

    stop_event = asyncio.Event()
    udp_responder: Optional[LanDiscoveryResponder] = None
    mdns = MdnsAdvertiser()
    heartbeat_task: Optional[asyncio.Task] = None

    def device_payload() -> dict:
        monitors = streamer.list_monitors()
        primary = monitors[0]
        return {
            "id": config["device_id"],
            "name": config["name"],
            "os": os_name,
            "ip": get_local_ip(),
            "port": port,
            "width": primary.width,
            "height": primary.height,
            "monitors": len(monitors),
            "room": config["room"],
            "pinRequired": bool(config["pin"]),
            "version": __version__,
        }

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        nonlocal udp_responder, heartbeat_task
        monitors = streamer.list_monitors()
        primary = monitors[0]

        udp_responder = LanDiscoveryResponder(device_payload)
        udp_responder.start()
        mdns.start(
            device_id=config["device_id"],
            name=config["name"],
            ip=local_ip,
            port=port,
            os_name=os_name,
            width=primary.width,
            height=primary.height,
        )

        if config.get("portal_url"):
            heartbeat_task = asyncio.create_task(
                portal_heartbeat_loop(config["portal_url"], device_payload, stop_event)
            )
        try:
            yield
        finally:
            stop_event.set()
            if heartbeat_task:
                try:
                    await asyncio.wait_for(heartbeat_task, timeout=3.0)
                except Exception:
                    pass
            if udp_responder:
                udp_responder.stop()
            mdns.stop()

    app = FastAPI(title="MouseWifi Agent", version=__version__, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/info")
    async def get_info():
        payload = device_payload()
        payload["monitorsList"] = [m.to_dict() for m in streamer.list_monitors()]
        return JSONResponse(payload)

    @app.get("/api/qr")
    async def get_qr():
        uri = build_pairing_uri(
            get_local_ip(), port, config["pin"], config["name"], config["room"]
        )
        qr = qrcode.QRCode(box_size=8, border=2)
        qr.add_data(uri)
        qr.make(fit=True)
        img = qr.make_image(fill_color="#10141b", back_color="#f2f4f7")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return Response(content=buf.getvalue(), media_type="image/png")

    @app.get("/api/frame")
    async def get_frame(
        pin: str = Query(default=""),
        monitor: int = Query(default=1),
        width: int = Query(default=960),
        quality: int = Query(default=60),
    ):
        if config["pin"] and pin != config["pin"]:
            return JSONResponse({"error": "PIN inválido"}, status_code=401)
        data, _ = await asyncio.to_thread(streamer.capture_jpeg, monitor, width, quality)
        return Response(content=data, media_type="image/jpeg")

    @app.websocket("/ws")
    async def ws_control(ws: WebSocket):
        await ws.accept()
        authenticated = not bool(config["pin"])
        screen_enabled = False
        monitor_index = 1
        fps = 16
        quality = 58
        max_width = 960
        stream_task: Optional[asyncio.Task] = None

        async def send_screen_loop():
            nonlocal monitor_index, fps, quality, max_width
            while screen_enabled:
                t0 = time.monotonic()
                try:
                    jpeg, mon = await asyncio.to_thread(
                        streamer.capture_jpeg, monitor_index, max_width, quality
                    )
                    # Prefixo 0x01 identifica frame JPEG binário
                    await ws.send_bytes(b"\x01" + jpeg)

                    # Envia posição relativa do cursor para desenhar o ponteiro na tela espelhada
                    cx, cy = controller.cursor_position()
                    nx = (cx - mon.left) / max(1, mon.width)
                    ny = (cy - mon.top) / max(1, mon.height)
                    await ws.send_json(
                        {
                            "type": "cursor",
                            "x": round(max(0.0, min(1.0, nx)), 4),
                            "y": round(max(0.0, min(1.0, ny)), 4),
                            "monitor": mon.index,
                        }
                    )
                except Exception:
                    break
                elapsed = time.monotonic() - t0
                delay = max(0.02, (1.0 / max(4, min(30, fps))) - elapsed)
                await asyncio.sleep(delay)

        try:
            await ws.send_json(
                {
                    "type": "hello",
                    "authenticated": authenticated,
                    "device": device_payload(),
                    "monitors": [m.to_dict() for m in streamer.list_monitors()],
                }
            )

            while True:
                raw = await ws.receive_text()
                msg = json.loads(raw)
                kind = msg.get("type")

                if kind == "auth":
                    if not config["pin"] or str(msg.get("pin", "")).strip() == config["pin"]:
                        authenticated = True
                        await ws.send_json(
                            {
                                "type": "auth_ok",
                                "device": device_payload(),
                                "monitors": [m.to_dict() for m in streamer.list_monitors()],
                            }
                        )
                    else:
                        await ws.send_json({"type": "auth_error", "message": "PIN incorreto"})
                    continue

                if kind == "ping":
                    await ws.send_json({"type": "pong", "ts": msg.get("ts")})
                    continue

                if not authenticated:
                    await ws.send_json({"type": "auth_required"})
                    continue

                if kind == "move":
                    controller.move_rel(float(msg.get("dx", 0)), float(msg.get("dy", 0)))
                elif kind == "abs_move":
                    mon = streamer.get_monitor(monitor_index)
                    controller.move_abs_in_rect(
                        float(msg.get("x", 0.5)),
                        float(msg.get("y", 0.5)),
                        mon.left,
                        mon.top,
                        mon.width,
                        mon.height,
                    )
                elif kind == "abs_click":
                    mon = streamer.get_monitor(monitor_index)
                    controller.move_abs_in_rect(
                        float(msg.get("x", 0.5)),
                        float(msg.get("y", 0.5)),
                        mon.left,
                        mon.top,
                        mon.width,
                        mon.height,
                    )
                    controller.click(str(msg.get("button", "left")), int(msg.get("count", 1)))
                elif kind == "click":
                    controller.click(str(msg.get("button", "left")), int(msg.get("count", 1)))
                elif kind == "mouse_down":
                    controller.mouse_down(str(msg.get("button", "left")))
                elif kind == "mouse_up":
                    controller.mouse_up(str(msg.get("button", "left")))
                elif kind == "scroll":
                    controller.scroll(float(msg.get("dx", 0)), float(msg.get("dy", 0)))
                elif kind == "text":
                    controller.type_text(str(msg.get("text", "")))
                elif kind == "key":
                    controller.press_key(str(msg.get("key", "")))
                elif kind == "screen":
                    want = bool(msg.get("enabled", False))
                    if "monitor" in msg:
                        monitor_index = int(msg["monitor"])
                    if "fps" in msg:
                        fps = int(msg["fps"])
                    if "quality" in msg:
                        quality = int(msg["quality"])
                    if "width" in msg:
                        max_width = int(msg["width"])

                    if want and not screen_enabled:
                        screen_enabled = True
                        stream_task = asyncio.create_task(send_screen_loop())
                    elif not want and screen_enabled:
                        screen_enabled = False
                        if stream_task:
                            stream_task.cancel()
                            stream_task = None

                    await ws.send_json(
                        {
                            "type": "screen_state",
                            "enabled": screen_enabled,
                            "monitor": monitor_index,
                            "fps": fps,
                            "quality": quality,
                        }
                    )

        except WebSocketDisconnect:
            pass
        finally:
            screen_enabled = False
            if stream_task:
                stream_task.cancel()

    return app


def print_banner(config: dict, port: int) -> None:
    ip = get_local_ip()
    uri = build_pairing_uri(ip, port, config["pin"], config["name"], config["room"])
    print("\n" + "=" * 54)
    print(f"  MouseWifi PC Agent v{__version__}")
    print("=" * 54)
    print(f"  PC      : {config['name']}")
    print(f"  Endereço: http://{ip}:{port}")
    print(f"  PIN     : {config['pin']}")
    print(f"  Sala    : {config['room']}")
    if config.get("portal_url"):
        print(f"  Portal  : {config['portal_url']}")
    print("=" * 54)
    print("  Escaneie este QR Code no app MouseWifi do celular:\n")
    qr = qrcode.QRCode(border=1)
    qr.add_data(uri)
    qr.make(fit=True)
    qr.print_ascii(invert=True)
    print("\n  Pressione Ctrl+C para encerrar.\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="MouseWifi PC Agent")
    parser.add_argument("--port", type=int, default=8765, help="Porta TCP do servidor (padrão: 8765)")
    parser.add_argument("--pin", type=str, default=None, help="PIN de 4 dígitos para pareamento")
    parser.add_argument("--room", type=str, default=None, help="Código da sala para listagem de PCs")
    parser.add_argument("--name", type=str, default=None, help="Nome exibido deste PC na listagem")
    parser.add_argument(
        "--portal",
        type=str,
        default=None,
        help="URL do portal Vercel para listar este PC automaticamente no app",
    )
    parser.add_argument("--no-tray", action="store_true", help="Não abrir ícone na bandeja do sistema")
    args = parser.parse_args()

    config = load_or_create_config(
        pin_override=args.pin,
        room_override=args.room,
        name_override=args.name,
        portal_override=args.portal,
    )
    print_banner(config, args.port)

    if not args.no_tray:
        start_tray(
            name=config["name"],
            ip=get_local_ip(),
            port=args.port,
            pin=config["pin"],
            room=config["room"],
            on_quit=lambda: os._exit(0),
        )

    app = create_app(config, args.port)
    uvicorn.run(app, host="0.0.0.0", port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
