"""Ícone opcional na bandeja do sistema para mostrar status, PIN e encerrar o agente."""

from __future__ import annotations

import threading
from typing import Callable, Optional


def start_tray(
    name: str,
    ip: str,
    port: int,
    pin: str,
    room: str,
    on_quit: Callable[[], None],
) -> Optional[threading.Thread]:
    try:
        import pystray
        from PIL import Image, ImageDraw
    except Exception:
        return None

    # Ícone simples na paleta Vantage (fundo azul-escuro + ponto lima ativo)
    img = Image.new("RGBA", (64, 64), (16, 20, 27, 255))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((6, 6, 58, 58), radius=14, outline=(56, 64, 77, 255), width=2)
    draw.ellipse((20, 20, 44, 44), fill=(195, 245, 76, 255))

    def _quit(icon, _item):
        icon.stop()
        on_quit()

    menu = pystray.Menu(
        pystray.MenuItem(f"MouseWifi · {name}", lambda: None, enabled=False),
        pystray.MenuItem(f"IP: {ip}:{port}", lambda: None, enabled=False),
        pystray.MenuItem(f"PIN: {pin}", lambda: None, enabled=False),
        pystray.MenuItem(f"Sala: {room}", lambda: None, enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Encerrar agente", _quit),
    )

    icon = pystray.Icon("mousewifi", img, f"MouseWifi ({ip}:{port})", menu)
    thread = threading.Thread(target=icon.run, name="mousewifi-tray", daemon=True)
    thread.start()
    return thread
