"""Controle de mouse e teclado de baixa latência (Win32 SendInput + fallback pynput)."""

from __future__ import annotations

import platform
import time
from typing import Tuple

IS_WINDOWS = platform.system() == "Windows"

if IS_WINDOWS:
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)

    INPUT_MOUSE = 0
    INPUT_KEYBOARD = 1

    MOUSEEVENTF_MOVE = 0x0001
    MOUSEEVENTF_LEFTDOWN = 0x0002
    MOUSEEVENTF_LEFTUP = 0x0004
    MOUSEEVENTF_RIGHTDOWN = 0x0008
    MOUSEEVENTF_RIGHTUP = 0x0010
    MOUSEEVENTF_MIDDLEDOWN = 0x0020
    MOUSEEVENTF_MIDDLEUP = 0x0040
    MOUSEEVENTF_WHEEL = 0x0800
    MOUSEEVENTF_HWHEEL = 0x01000
    MOUSEEVENTF_ABSOLUTE = 0x8000
    MOUSEEVENTF_VIRTUALDESK = 0x4000

    KEYEVENTF_KEYUP = 0x0002
    KEYEVENTF_UNICODE = 0x0004

    ULONG_PTR = ctypes.c_ulonglong if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_ulong

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG),
            ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", wintypes.DWORD),
            ("wParamL", wintypes.WORD),
            ("wParamH", wintypes.WORD),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("union", _INPUT_UNION)]

    class POINT(ctypes.Structure):
        _fields_ = [("x", wintypes.LONG), ("y", wintypes.LONG)]

    VK_MAP = {
        "enter": 0x0D,
        "return": 0x0D,
        "backspace": 0x08,
        "tab": 0x09,
        "escape": 0x1B,
        "esc": 0x1B,
        "space": 0x20,
        "delete": 0x2E,
        "home": 0x24,
        "end": 0x23,
        "page_up": 0x21,
        "page_down": 0x22,
        "arrow_left": 0x25,
        "arrow_up": 0x26,
        "arrow_right": 0x27,
        "arrow_down": 0x28,
        "win": 0x5B,
        "ctrl": 0x11,
        "alt": 0x12,
        "shift": 0x10,
        "volume_mute": 0xAD,
        "volume_down": 0xAE,
        "volume_up": 0xAF,
        "media_next": 0xB0,
        "media_prev": 0xB1,
        "media_play_pause": 0xB3,
        "f5": 0x74,
        "f11": 0x7A,
    }

    def _send_input(*inputs: INPUT) -> None:
        arr = (INPUT * len(inputs))(*inputs)
        user32.SendInput(len(inputs), ctypes.byref(arr), ctypes.sizeof(INPUT))

    def _vk_tap(vk: int) -> None:
        down = INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk)))
        up = INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk, dwFlags=KEYEVENTF_KEYUP)),
        )
        _send_input(down, up)

    def _vk_combo(vks: list[int]) -> None:
        downs = [INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk))) for vk in vks]
        ups = [
            INPUT(
                type=INPUT_KEYBOARD,
                union=_INPUT_UNION(ki=KEYBDINPUT(wVk=vk, dwFlags=KEYEVENTF_KEYUP)),
            )
            for vk in reversed(vks)
        ]
        _send_input(*(downs + ups))


class InputController:
    """Controla mouse e teclado de forma rápida no Windows, macOS e Linux."""

    def __init__(self) -> None:
        self._mouse = None
        self._keyboard = None
        self._rem_x = 0.0
        self._rem_y = 0.0
        if not IS_WINDOWS:
            from pynput.keyboard import Controller as KbController
            from pynput.mouse import Controller as MouseController

            self._mouse = MouseController()
            self._keyboard = KbController()

    def screen_size(self) -> Tuple[int, int]:
        if IS_WINDOWS:
            return int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1))
        return 1920, 1080

    def cursor_position(self) -> Tuple[int, int]:
        if IS_WINDOWS:
            pt = POINT()
            user32.GetCursorPos(ctypes.byref(pt))
            return int(pt.x), int(pt.y)
        if self._mouse is not None:
            pos = self._mouse.position
            return int(pos[0]), int(pos[1])
        return 0, 0

    def move_rel(self, dx: float, dy: float) -> None:
        """Move com acumulador subpixel para movimentos lentos ficarem macios sem perda."""
        total_x = dx + self._rem_x
        total_y = dy + self._rem_y
        ix = int(total_x)
        iy = int(total_y)
        self._rem_x = total_x - ix
        self._rem_y = total_y - iy
        if ix == 0 and iy == 0:
            return
        if IS_WINDOWS:
            inp = INPUT(
                type=INPUT_MOUSE,
                union=_INPUT_UNION(mi=MOUSEINPUT(dx=ix, dy=iy, dwFlags=MOUSEEVENTF_MOVE)),
            )
            _send_input(inp)
        elif self._mouse is not None:
            self._mouse.move(ix, iy)

    def move_abs_in_rect(
        self,
        nx: float,
        ny: float,
        left: int,
        top: int,
        width: int,
        height: int,
    ) -> None:
        """Move o cursor para a posição normalizada (0..1) dentro do monitor selecionado."""
        clamped_x = max(0.0, min(1.0, nx))
        clamped_y = max(0.0, min(1.0, ny))
        target_x = int(left + clamped_x * max(1, width - 1))
        target_y = int(top + clamped_y * max(1, height - 1))

        if IS_WINDOWS:
            v_left = int(user32.GetSystemMetrics(76))
            v_top = int(user32.GetSystemMetrics(77))
            v_width = max(1, int(user32.GetSystemMetrics(78)))
            v_height = max(1, int(user32.GetSystemMetrics(79)))
            abs_x = int(((target_x - v_left) * 65535) / v_width)
            abs_y = int(((target_y - v_top) * 65535) / v_height)
            inp = INPUT(
                type=INPUT_MOUSE,
                union=_INPUT_UNION(
                    mi=MOUSEINPUT(
                        dx=abs_x,
                        dy=abs_y,
                        dwFlags=MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
                    )
                ),
            )
            _send_input(inp)
        elif self._mouse is not None:
            self._mouse.position = (target_x, target_y)

    def mouse_down(self, button: str = "left") -> None:
        if IS_WINDOWS:
            flag = {
                "left": MOUSEEVENTF_LEFTDOWN,
                "right": MOUSEEVENTF_RIGHTDOWN,
                "middle": MOUSEEVENTF_MIDDLEDOWN,
            }.get(button, MOUSEEVENTF_LEFTDOWN)
            _send_input(INPUT(type=INPUT_MOUSE, union=_INPUT_UNION(mi=MOUSEINPUT(dwFlags=flag))))
        elif self._mouse is not None:
            from pynput.mouse import Button

            btn = getattr(Button, button, Button.left)
            self._mouse.press(btn)

    def mouse_up(self, button: str = "left") -> None:
        if IS_WINDOWS:
            flag = {
                "left": MOUSEEVENTF_LEFTUP,
                "right": MOUSEEVENTF_RIGHTUP,
                "middle": MOUSEEVENTF_MIDDLEUP,
            }.get(button, MOUSEEVENTF_LEFTUP)
            _send_input(INPUT(type=INPUT_MOUSE, union=_INPUT_UNION(mi=MOUSEINPUT(dwFlags=flag))))
        elif self._mouse is not None:
            from pynput.mouse import Button

            btn = getattr(Button, button, Button.left)
            self._mouse.release(btn)

    def click(self, button: str = "left", count: int = 1) -> None:
        for _ in range(max(1, min(count, 3))):
            self.mouse_down(button)
            self.mouse_up(button)
            if count > 1:
                time.sleep(0.03)

    def scroll(self, dx: float = 0.0, dy: float = 0.0) -> None:
        if IS_WINDOWS:
            if dy:
                amount = int(round(dy * 120))
                _send_input(
                    INPUT(
                        type=INPUT_MOUSE,
                        union=_INPUT_UNION(mi=MOUSEINPUT(mouseData=amount & 0xFFFFFFFF, dwFlags=MOUSEEVENTF_WHEEL)),
                    )
                )
            if dx:
                amount = int(round(dx * 120))
                _send_input(
                    INPUT(
                        type=INPUT_MOUSE,
                        union=_INPUT_UNION(mi=MOUSEINPUT(mouseData=amount & 0xFFFFFFFF, dwFlags=MOUSEEVENTF_HWHEEL)),
                    )
                )
        elif self._mouse is not None:
            self._mouse.scroll(int(round(dx)), int(round(dy)))

    def type_text(self, text: str) -> None:
        if not text:
            return
        if IS_WINDOWS:
            inputs: list[INPUT] = []
            for ch in text:
                if ch == "\n":
                    self.press_key("enter")
                    continue
                code = ord(ch)
                inputs.append(
                    INPUT(
                        type=INPUT_KEYBOARD,
                        union=_INPUT_UNION(ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE)),
                    )
                )
                inputs.append(
                    INPUT(
                        type=INPUT_KEYBOARD,
                        union=_INPUT_UNION(
                            ki=KEYBDINPUT(wVk=0, wScan=code, dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)
                        ),
                    )
                )
            if inputs:
                _send_input(*inputs)
        elif self._keyboard is not None:
            self._keyboard.type(text)

    def press_key(self, key: str) -> None:
        k = key.lower().strip()
        if IS_WINDOWS:
            if k == "alt_tab":
                _vk_combo([0x12, 0x09])
                return
            if k == "copy":
                _vk_combo([0x11, 0x43])
                return
            if k == "paste":
                _vk_combo([0x11, 0x56])
                return
            if k == "undo":
                _vk_combo([0x11, 0x5A])
                return
            if k == "close_window":
                _vk_combo([0x12, 0x73])
                return
            vk = VK_MAP.get(k)
            if vk is not None:
                _vk_tap(vk)
            elif len(k) == 1:
                self.type_text(k)
        elif self._keyboard is not None:
            from pynput.keyboard import Key

            special = {
                "enter": Key.enter,
                "backspace": Key.backspace,
                "tab": Key.tab,
                "escape": Key.esc,
                "esc": Key.esc,
                "space": Key.space,
                "delete": Key.delete,
                "arrow_left": Key.left,
                "arrow_right": Key.right,
                "arrow_up": Key.up,
                "arrow_down": Key.down,
                "win": Key.cmd,
            }.get(k)
            if special is not None:
                self._keyboard.press(special)
                self._keyboard.release(special)
            elif len(k) == 1:
                self._keyboard.type(k)
