"""Captura de tela em tempo real (mss + Pillow JPEG) com suporte a múltiplos monitores."""

from __future__ import annotations

import io
from dataclasses import dataclass
from typing import List, Tuple

import mss
from PIL import Image


@dataclass(frozen=True)
class MonitorInfo:
    index: int
    left: int
    top: int
    width: int
    height: int

    def to_dict(self) -> dict:
        return {
            "index": self.index,
            "left": self.left,
            "top": self.top,
            "width": self.width,
            "height": self.height,
        }


class ScreenStreamer:
    """Captura frames JPEG otimizados para transmissão via WebSocket na LAN."""

    def list_monitors(self) -> List[MonitorInfo]:
        with mss.mss() as sct:
            # monitors[0] é o desktop virtual inteiro; monitors[1..] são telas individuais
            raw = sct.monitors
            if len(raw) <= 1:
                m = raw[0]
                return [MonitorInfo(0, m["left"], m["top"], m["width"], m["height"])]
            return [
                MonitorInfo(i, m["left"], m["top"], m["width"], m["height"])
                for i, m in enumerate(raw[1:], start=1)
            ]

    def get_monitor(self, monitor_index: int = 1) -> MonitorInfo:
        monitors = self.list_monitors()
        for m in monitors:
            if m.index == monitor_index:
                return m
        return monitors[0]

    def capture_jpeg(
        self,
        monitor_index: int = 1,
        max_width: int = 960,
        quality: int = 60,
    ) -> Tuple[bytes, MonitorInfo]:
        with mss.mss() as sct:
            raw = sct.monitors
            idx = monitor_index if 0 < monitor_index < len(raw) else (1 if len(raw) > 1 else 0)
            mon = raw[idx]
            shot = sct.grab(mon)
            img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")

            if max_width > 0 and img.width > max_width:
                ratio = max_width / float(img.width)
                new_h = max(1, int(img.height * ratio))
                img = img.resize((max_width, new_h), Image.Resampling.BILINEAR)

            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=max(25, min(90, quality)), optimize=False)
            info = MonitorInfo(idx, mon["left"], mon["top"], mon["width"], mon["height"])
            return buf.getvalue(), info
