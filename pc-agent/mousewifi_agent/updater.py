"""Auto-atualização do MouseWifi PC Agent direto do GitHub Releases."""

from __future__ import annotations

import os
import platform
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Optional

import httpx

from . import __version__

GITHUB_REPO = os.environ.get("MOUSEWIFI_GITHUB_REPO", "kauancarvalhomk-arch/mousewifi")
LATEST_RELEASE_API = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"


def parse_version(tag: str) -> tuple[int, ...]:
    cleaned = tag.strip().lstrip("vV").split("-")[0]
    parts = []
    for p in cleaned.split("."):
        try:
            parts.append(int(p))
        except ValueError:
            parts.append(0)
    return tuple(parts) or (0,)


def _asset_pattern() -> str:
    sys_name = platform.system().lower()
    if sys_name == "windows":
        return "windows"
    if sys_name == "darwin":
        return "macos"
    return "linux"


def check_for_update(timeout: float = 5.0) -> Optional[dict]:
    """Consulta a última release no GitHub e informa se há versão mais nova."""
    try:
        with httpx.Client(timeout=timeout, follow_redirects=True) as client:
            res = client.get(
                LATEST_RELEASE_API,
                headers={
                    "Accept": "application/vnd.github+json",
                    "User-Agent": f"MouseWifi-Agent/{__version__}",
                },
            )
            if res.status_code != 200:
                return None
            data = res.json()
    except Exception:
        return None

    tag = str(data.get("tag_name") or "").strip()
    if not tag:
        return None

    current_tuple = parse_version(__version__)
    latest_tuple = parse_version(tag)
    has_update = latest_tuple > current_tuple

    target_key = _asset_pattern()
    download_url = None
    for asset in data.get("assets", []):
        name = str(asset.get("name", "")).lower()
        if target_key in name:
            download_url = asset.get("browser_download_url")
            break

    return {
        "currentVersion": __version__,
        "latestVersion": tag.lstrip("vV"),
        "tag": tag,
        "hasUpdate": has_update,
        "downloadUrl": download_url,
        "releaseUrl": data.get("html_url"),
        "isFrozen": bool(getattr(sys, "frozen", False)),
    }


def download_and_replace_windows_exe(download_url: str, relaunch_args: list[str] | None = None) -> bool:
    """Baixa o novo .exe e substitui o executável atual reiniciando automaticamente."""
    if platform.system() != "Windows" or not getattr(sys, "frozen", False):
        return False

    current_exe = Path(sys.executable).resolve()
    staged_exe = current_exe.with_name(current_exe.stem + ".update.exe")

    print(f"  Baixando atualização de {download_url} ...")
    try:
        with httpx.Client(timeout=120.0, follow_redirects=True) as client:
            with client.stream("GET", download_url) as resp:
                resp.raise_for_status()
                with staged_exe.open("wb") as f:
                    for chunk in resp.iter_bytes(chunk_size=131072):
                        if chunk:
                            f.write(chunk)
    except Exception as exc:
        print(f"  Falha ao baixar atualização: {exc}")
        try:
            staged_exe.unlink(missing_ok=True)
        except Exception:
            pass
        return False

    if not staged_exe.exists() or staged_exe.stat().st_size < 1_000_000:
        print("  Arquivo baixado inválido; mantendo versão atual.")
        try:
            staged_exe.unlink(missing_ok=True)
        except Exception:
            pass
        return False

    args_str = " ".join(f'"{a}"' for a in (relaunch_args or []))
    bat_path = Path(tempfile.gettempdir()) / f"mousewifi_self_update_{os.getpid()}.bat"
    bat_script = f"""@echo off
ping 127.0.0.1 -n 3 > nul
move /Y "{staged_exe}" "{current_exe}" > nul
if errorlevel 1 (
  ping 127.0.0.1 -n 3 > nul
  move /Y "{staged_exe}" "{current_exe}" > nul
)
start "" "{current_exe}" {args_str}
del "%~f0"
"""
    bat_path.write_text(bat_script, encoding="utf-8")

    print("  Atualização baixada! Reiniciando MouseWifi Agent na nova versão...")
    creationflags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(
        subprocess, "CREATE_NEW_PROCESS_GROUP", 0
    )
    subprocess.Popen(
        ["cmd.exe", "/c", str(bat_path)],
        creationflags=creationflags,
        close_fds=True,
    )
    return True


def run_startup_auto_update(argv: list[str]) -> None:
    """Executa verificação silenciosa ao iniciar e atualiza o .exe automaticamente se houver release nova."""
    info = check_for_update(timeout=4.0)
    if not info or not info["hasUpdate"]:
        return

    print(
        f"\n  Nova versão encontrada no GitHub: v{info['latestVersion']} (atual: v{info['currentVersion']})"
    )
    if info["isFrozen"] and info.get("downloadUrl") and platform.system() == "Windows":
        if download_and_replace_windows_exe(info["downloadUrl"], argv):
            os._exit(0)
    else:
        print(f"  Baixe em: {info.get('releaseUrl') or 'https://mousewifi.vercel.app/baixar'}")
