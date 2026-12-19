"""Captura de tela em tempo real (mss persistente + Pillow JPEG rápido) com múltiplos monitores."""

from __future__ import annotations

import io
import threading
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
    """Captura frames JPEG otimizados reutilizando a instância mss por thread (sem reabrir GDI a cada frame)."""

    def __init__(self) -> None:
        self._tls = threading.local()

    def _get_sct(self) -> mss.mss:
        sct = getattr(self._tls, "sct", None)
        if sct is None:
            sct = mss.mss()
            self._tls.sct = sct
        return sct

    def list_monitors(self) -> List[MonitorInfo]:
        sct = self._get_sct()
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
        max_width: int = 800,
        quality: int = 52,
    ) -> Tuple[bytes, MonitorInfo]:
        sct = self._get_sct()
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
        img.save(
            buf,
            format="JPEG",
            quality=max(25, min(85, quality)),
            subsampling=2,
            optimize=False,
        )
        info = MonitorInfo(idx, mon["left"], mon["top"], mon["width"], mon["height"])
        return buf.getvalue(), info
