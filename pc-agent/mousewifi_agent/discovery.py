"""Descoberta automática de PCs na rede local (UDP + mDNS) e registro opcional na listagem do portal."""

from __future__ import annotations

import asyncio
import json
import socket
import threading
import time
from typing import Callable, Dict, Optional

import httpx

DISCOVERY_PORT = 41234
DISCOVERY_MAGIC = "MOUSEWIFI_DISCOVER"


def get_local_ip() -> str:
    """Descobre o IP LAN principal desta máquina sem precisar de tráfego externo."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("10.255.255.255", 1))
        ip = sock.getsockname()[0]
    except Exception:
        try:
            ip = socket.gethostbyname(socket.gethostname())
        except Exception:
            ip = "127.0.0.1"
    finally:
        sock.close()
    return ip


class LanDiscoveryResponder:
    """Responde a pacotes UDP de descoberta na porta 41234 para listagem instantânea na LAN."""

    def __init__(self, payload_provider: Callable[[], Dict]) -> None:
        self._payload_provider = payload_provider
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="mousewifi-udp", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _run(self) -> None:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
            sock.bind(("", DISCOVERY_PORT))
            sock.settimeout(1.0)
        except OSError:
            sock.close()
            return

        last_announce = 0.0
        while not self._stop.is_set():
            now = time.monotonic()
            if now - last_announce >= 5.0:
                last_announce = now
                try:
                    data = json.dumps(
                        {"type": "mousewifi_announce", **self._payload_provider()}
                    ).encode("utf-8")
                    sock.sendto(data, ("255.255.255.255", DISCOVERY_PORT))
                except OSError:
                    pass

            try:
                msg, addr = sock.recvfrom(1024)
            except socket.timeout:
                continue
            except OSError:
                break

            if DISCOVERY_MAGIC.encode("utf-8") in msg:
                try:
                    reply = json.dumps(
                        {"type": "mousewifi_here", **self._payload_provider()}
                    ).encode("utf-8")
                    sock.sendto(reply, addr)
                except OSError:
                    pass

        sock.close()


class MdnsAdvertiser:
    """Anuncia o agente como _mousewifi._tcp.local. via Zeroconf."""

    def __init__(self) -> None:
        self._zc = None
        self._info = None

    def start(self, device_id: str, name: str, ip: str, port: int, os_name: str, width: int, height: int) -> None:
        try:
            from zeroconf import ServiceInfo, Zeroconf

            safe = "".join(ch if ch.isalnum() or ch in "-_" else "-" for ch in name).strip("-") or "pc"
            svc_name = f"{safe}-{device_id[:6]}._mousewifi._tcp.local."
            self._info = ServiceInfo(
                "_mousewifi._tcp.local.",
                svc_name,
                addresses=[socket.inet_aton(ip)],
                port=port,
                properties={
                    b"id": device_id.encode("utf-8"),
                    b"name": name.encode("utf-8"),
                    b"os": os_name.encode("utf-8"),
                    b"res": f"{width}x{height}".encode("utf-8"),
                },
            )
            self._zc = Zeroconf()
            self._zc.register_service(self._info)
        except Exception:
            self._zc = None
            self._info = None

    def stop(self) -> None:
        if self._zc and self._info:
            try:
                self._zc.unregister_service(self._info)
                self._zc.close()
            except Exception:
                pass


async def portal_heartbeat_loop(
    portal_url: str,
    payload_provider: Callable[[], Dict],
    stop_event: asyncio.Event,
    interval_sec: float = 15.0,
) -> None:
    """Mantém este PC listado na sala do portal web para descoberta automática no celular."""
    endpoint = portal_url.rstrip("/") + "/api/devices"
    async with httpx.AsyncClient(timeout=6.0) as client:
        while not stop_event.is_set():
            try:
                payload = payload_provider()
                await client.post(endpoint, json=payload)
            except Exception:
                pass
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=interval_sec)
            except asyncio.TimeoutError:
                continue

        # Avisa que está saindo ao encerrar
        try:
            payload = payload_provider()
            await client.delete(
                endpoint,
                params={"id": payload["id"], "room": payload.get("room", "")},
            )
        except Exception:
            pass
