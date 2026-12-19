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
import struct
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
from fastapi.responses import HTMLResponse, JSONResponse, Response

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
from .updater import check_for_update, download_and_replace_windows_exe, run_startup_auto_update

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
    if not cfg.get("portal_url"):
        cfg["portal_url"] = os.environ.get("MOUSEWIFI_PORTAL_URL", "https://mousewifi.vercel.app")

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

    @app.get("/", response_class=HTMLResponse)
    async def local_remote_ui():
        return HTMLResponse(
            f"""<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>MouseWifi · {config['name']}</title>
<style>
body{{margin:0;background:#070b10;color:#eef1f4;font-family:system-ui,sans-serif;padding:16px;display:flex;flex-direction:column;gap:12px;height:100dvh;box-sizing:border-box}}
.row{{display:flex;gap:8px;align-items:center}}.btn{{height:48px;padding:0 16px;border-radius:999px;border:1px solid #37414f;background:#10151c;color:#eef1f4;font-weight:500;cursor:pointer}}
.btn.p{{background:#c5f34b;color:#131c05;border:0}}.pad{{flex:1;background:#10151c;border:1px solid #37414f;border-radius:16px;touch-action:none;display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden}}
img{{width:100%;height:100%;object-fit:contain;display:none}}input{{height:48px;border-radius:12px;border:1px solid #37414f;background:#10151c;color:#eef1f4;padding:0 12px;flex:1}}
</style></head><body>
<div class="row"><strong>{config['name']}</strong><span id="st" style="color:#8c97a4;margin-left:auto">Desconectado</span></div>
<div class="row"><input id="pin" placeholder="PIN (4 dígitos)" inputmode="numeric"><button class="btn p" id="con">Conectar</button><button class="btn" id="scr">Tela</button></div>
<div class="pad" id="pad"><span id="hint" style="color:#8c97a4">Arraste para mover · Toque para clicar</span><img id="img" alt="Tela ao vivo"></div>
<div class="row"><button class="btn" style="flex:1" id="bl">Esquerdo</button><button class="btn" style="flex:1" id="br">Direito</button></div>
<script>
let ws,screenOn=false,lx=0,ly=0,moved=false,downT=0,prevUrl=null;
const st=document.getElementById('st'),img=document.getElementById('img'),hint=document.getElementById('hint');
function send(o){{if(ws&&ws.readyState===1)ws.send(JSON.stringify(o));}}
document.getElementById('con').onclick=()=>{{
  if(ws)ws.close();
  ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws');
  ws.binaryType='arraybuffer';
  st.textContent='Conectando...';
  ws.onopen=()=>send({{type:'auth',pin:document.getElementById('pin').value.trim()}});
  ws.onmessage=(e)=>{{
    if(typeof e.data==='string'){{
      const m=JSON.parse(e.data);
      if(m.type==='auth_ok'||(m.type==='hello'&&m.authenticated)){{st.textContent='Conectado';st.style.color='#c5f34b';}}
      if(m.type==='auth_error'){{st.textContent='PIN incorreto';st.style.color='#f26b6b';}}
      return;
    }}
    const v=new Uint8Array(e.data);
    if(v.length>2&&v[0]===1){{
      const url=URL.createObjectURL(new Blob([v.subarray(1)],{{type:'image/jpeg'}}));
      if(prevUrl)URL.revokeObjectURL(prevUrl);prevUrl=url;img.src=url;img.style.display='block';hint.style.display='none';
    }}
  }};
  ws.onclose=()=>{{st.textContent='Desconectado';st.style.color='#8c97a4';screenOn=false;}};
}};
document.getElementById('scr').onclick=()=>{{screenOn=!screenOn;send({{type:'screen',enabled:screenOn,fps:15,quality:55,width:960}});if(!screenOn){{img.style.display='none';hint.style.display='block';}}}};
document.getElementById('bl').onclick=()=>send({{type:'click',button:'left'}});
document.getElementById('br').onclick=()=>send({{type:'click',button:'right'}});
const pad=document.getElementById('pad');
pad.onpointerdown=(e)=>{{pad.setPointerCapture(e.pointerId);lx=e.clientX;ly=e.clientY;moved=false;downT=Date.now();}};
pad.onpointermove=(e)=>{{if(!e.buttons)return;const dx=e.clientX-lx,dy=e.clientY-ly;if(Math.abs(dx)>2||Math.abs(dy)>2)moved=true;lx=e.clientX;ly=e.clientY;send({{type:'move',dx:dx*1.7,dy:dy*1.7}});}};
pad.onpointerup=(e)=>{{if(!moved&&Date.now()-downT<250){{if(screenOn){{const r=pad.getBoundingClientRect();send({{type:'abs_click',x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height,button:'left'}});}}else{{send({{type:'click',button:'left'}});}}}}}};
</script></body></html>"""
        )

    @app.get("/api/info")
    async def get_info():
        payload = device_payload()
        payload["monitorsList"] = [m.to_dict() for m in streamer.list_monitors()]
        return JSONResponse(payload)

    @app.get("/api/update")
    async def get_update_status():
        info = await asyncio.to_thread(check_for_update, 5.0)
        return JSONResponse(info or {"currentVersion": __version__, "hasUpdate": False})

    @app.post("/api/update")
    async def trigger_update():
        info = await asyncio.to_thread(check_for_update, 5.0)
        if not info or not info.get("hasUpdate") or not info.get("downloadUrl"):
            return JSONResponse({"ok": False, "message": "Já está na versão mais recente."})
        ok = await asyncio.to_thread(
            download_and_replace_windows_exe, info["downloadUrl"], sys.argv[1:]
        )
        if ok:
            asyncio.get_running_loop().call_later(0.4, lambda: os._exit(0))
            return JSONResponse({"ok": True, "updatingTo": info["latestVersion"]})
        return JSONResponse(
            {"ok": False, "message": "Auto-update disponível no executável Windows (.exe)."}
        )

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

    def _enable_tcp_nodelay(ws: WebSocket) -> None:
        try:
            transport = getattr(ws, "_transport", None)
            if transport is None:
                scope_transport = ws.scope.get("transport")
                transport = scope_transport
            if transport is not None:
                sock = transport.get_extra_info("socket")
                if sock is not None:
                    sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except Exception:
            pass

    @app.websocket("/ws/screen")
    async def ws_screen(ws: WebSocket):
        """Canal WebSocket dedicado ao espelhamento da tela para nunca travar o input do mouse."""
        await ws.accept()
        _enable_tcp_nodelay(ws)
        authenticated = not bool(config["pin"])
        monitor_index = 1
        fps = 14
        quality = 50
        max_width = 760
        streaming = False
        stream_task: Optional[asyncio.Task] = None

        async def _stream_loop():
            nonlocal monitor_index, fps, quality, max_width
            while streaming:
                t0 = time.monotonic()
                try:
                    jpeg, mon = await asyncio.to_thread(
                        streamer.capture_jpeg, monitor_index, max_width, quality
                    )
                    cx, cy = controller.cursor_position()
                    nx = max(0.0, min(1.0, (cx - mon.left) / max(1, mon.width)))
                    ny = max(0.0, min(1.0, (cy - mon.top) / max(1, mon.height)))
                    # Frame único: [0x02][cx_u16][cy_u16][monitor_u8] + JPEG (zero mensagens extras!)
                    header = struct.pack(">BHHB", 0x02, int(nx * 65535), int(ny * 65535), mon.index & 0xFF)
                    await ws.send_bytes(header + jpeg)
                except Exception:
                    break
                elapsed = time.monotonic() - t0
                delay = max(0.015, (1.0 / max(4, min(25, fps))) - elapsed)
                await asyncio.sleep(delay)

        try:
            while True:
                raw = await ws.receive_text()
                msg = json.loads(raw)
                kind = msg.get("type")
                if kind == "auth":
                    if not config["pin"] or str(msg.get("pin", "")).strip() == config["pin"]:
                        authenticated = True
                        await ws.send_json({"type": "auth_ok"})
                    else:
                        await ws.send_json({"type": "auth_error"})
                elif kind == "config" and authenticated:
                    if "monitor" in msg:
                        monitor_index = int(msg["monitor"])
                    if "fps" in msg:
                        fps = int(msg["fps"])
                    if "quality" in msg:
                        quality = int(msg["quality"])
                    if "width" in msg:
                        max_width = int(msg["width"])
                    want = bool(msg.get("enabled", True))
                    if want and not streaming:
                        streaming = True
                        stream_task = asyncio.create_task(_stream_loop())
                    elif not want and streaming:
                        streaming = False
                        if stream_task:
                            stream_task.cancel()
                            stream_task = None
        except WebSocketDisconnect:
            pass
        finally:
            streaming = False
            if stream_task:
                stream_task.cancel()

    @app.websocket("/ws")
    async def ws_control(ws: WebSocket):
        await ws.accept()
        _enable_tcp_nodelay(ws)
        authenticated = not bool(config["pin"])
        screen_enabled = False
        monitor_index = 1
        fps = 14
        quality = 52
        max_width = 800
        stream_task: Optional[asyncio.Task] = None

        async def send_screen_loop():
            nonlocal monitor_index, fps, quality, max_width
            while screen_enabled:
                t0 = time.monotonic()
                try:
                    jpeg, mon = await asyncio.to_thread(
                        streamer.capture_jpeg, monitor_index, max_width, quality
                    )
                    await ws.send_bytes(b"\x01" + jpeg)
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
                delay = max(0.02, (1.0 / max(4, min(25, fps))) - elapsed)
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
                event = await ws.receive()
                if event.get("type") == "websocket.disconnect":
                    break

                # Caminho rápido binário (latência < 1 ms, zero JSON parse)
                raw_bytes = event.get("bytes")
                if raw_bytes:
                    if not authenticated:
                        continue
                    op = raw_bytes[0]
                    if op == 0x10 and len(raw_bytes) >= 5:
                        dx_i, dy_i = struct.unpack(">hh", raw_bytes[1:5])
                        controller.move_rel(dx_i / 10.0, dy_i / 10.0)
                    elif op == 0x11 and len(raw_bytes) >= 5:
                        dx_i, dy_i = struct.unpack(">hh", raw_bytes[1:5])
                        controller.scroll(dx_i / 10.0, dy_i / 10.0)
                    elif op == 0x12 and len(raw_bytes) >= 3:
                        btn_map = {0: "left", 1: "right", 2: "middle"}
                        controller.click(btn_map.get(raw_bytes[1], "left"), raw_bytes[2] or 1)
                    continue

                raw = event.get("text")
                if not raw:
                    continue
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
    if platform.system() == "Windows":
        print("\n  Se o celular nao conectar no Wi-Fi (Rede Publica), libere a porta")
        print(f"  no Firewall executando o PowerShell como Administrador:")
        print(
            f'  New-NetFirewallRule -DisplayName "MouseWifi {port}" -Direction Inbound -Protocol TCP -LocalPort {port} -Action Allow'
        )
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
    parser.add_argument("--no-auto-update", action="store_true", help="Desativar atualização automática ao iniciar")
    args = parser.parse_args()

    if not args.no_auto_update:
        run_startup_auto_update(sys.argv[1:])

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
            on_check_update=lambda: run_startup_auto_update(sys.argv[1:]),
        )

    app = create_app(config, args.port)
    uvicorn.run(
        app,
        host="0.0.0.0",
        port=args.port,
        log_level="warning",
        ws_per_message_deflate=False,
    )


if __name__ == "__main__":
    main()
