"""Empacota o MouseWifi PC Agent em executável único via PyInstaller."""

from __future__ import annotations

import platform
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENTRY = ROOT / "launcher.py"


def main() -> None:
    system = platform.system().lower()
    name = (
        "MouseWifi-Agent-Windows"
        if system == "windows"
        else ("MouseWifi-Agent-macOS" if system == "darwin" else "MouseWifi-Agent-Linux")
    )

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--onefile",
        "--name",
        name,
        "--clean",
        "--collect-submodules",
        "uvicorn",
        "--collect-submodules",
        "websockets",
        "--collect-submodules",
        "zeroconf",
        str(ENTRY),
    ]
    print("Executando:", " ".join(cmd))
    subprocess.check_call(cmd, cwd=ROOT)


if __name__ == "__main__":
    main()
