"""WebNovel AI Assistant - one-click launcher.

Doube-click the generated .exe to:
  1. Change into webapp/ dir (the full-stack Next.js app)
  2. Check Node.js is installed
  3. npm install on first run
  4. Kill any leftover dev server on port 3000
  5. Start `npm run dev`
  6. Wait until http://localhost:3000/chat responds 200
  7. Open the browser

Pure stdlib — PyInstaller bundles into a single ~8MB .exe.
"""
from __future__ import annotations

import socket
import subprocess
import sys
import time
import webbrowser
from pathlib import Path


# When frozen by PyInstaller, sys.executable points to the .exe file itself.
# App dir = the folder containing package.json (the Next.js full-stack app, named webapp/).
APP_DIR_NAME = "webapp"


def _find_app_dir() -> Path:
    if getattr(sys, "frozen", False):
        start = Path(sys.executable).parent
    else:
        start = Path(__file__).resolve().parent
    # Walk up (max 6 levels) looking for a child folder with package.json
    for candidate in [start] + list(start.parents[:6]):
        for name in (APP_DIR_NAME, "frontend"):
            d = candidate / name
            if (d / "package.json").exists():
                return d
    # Fallback: any sub-folder that looks like a Next.js app
    try:
        for d in start.iterdir():
            if d.is_dir() and (d / "package.json").exists():
                return d
    except OSError:
        pass
    return start / APP_DIR_NAME


APP_DIR = _find_app_dir()
EXE_DIR = APP_DIR.parent


def log(msg: str) -> None:
    print(msg, flush=True)


def find_node() -> str | None:
    for name in ("node", "node.exe"):
        try:
            r = subprocess.run([name, "--version"], capture_output=True, text=True, timeout=5)
            if r.returncode == 0:
                return name
        except (FileNotFoundError, OSError):
            continue
    return None


def port_in_use(port: int = 3000) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.3)
        try:
            s.connect(("127.0.0.1", port))
            return True
        except OSError:
            return False


def wait_for_http(path: str = "/chat", port: int = 3000, timeout: int = 90) -> bool:
    import urllib.request
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://localhost:{port}{path}", timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(1.5)
    return False


def detect_api_key() -> bool:
    for name in (".env.local", ".env"):
        f = APP_DIR / name
        if f.exists():
            for line in f.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith("ZHIPU_API_KEY=") and "=".join(line.split("=")[1:]).strip().strip('"').strip("'"):
                    return True
    return False


def main() -> None:
    print("=" * 52)
    print("  WebNovel AI Assistant  -  Quick Start")
    print("  Press Ctrl+C to stop the dev server")
    print("=" * 52)

    node = find_node()
    if not node:
        print("[ERROR] Node.js not found. Install Node.js 18+ first: https://nodejs.org/")
        print("        Then double-click this exe again.")
        input("\nPress Enter to exit...")
        sys.exit(1)
    print(f"[OK] Found node  ({node})")

    if not APP_DIR.exists():
        print(f"[ERROR] webapp/ folder not found at {APP_DIR}")
        input("\nPress Enter to exit...")
        sys.exit(1)

    # First run: npm install
    if not (APP_DIR / "node_modules").exists():
        print("[SETUP] First run — installing dependencies (1-3 min)...")
        r = subprocess.run(
            ["npm.cmd", "install"],
            cwd=str(APP_DIR),
            shell=False,
        )
        if r.returncode != 0:
            print("[ERROR] npm install failed. Check your network.")
            input("\nPress Enter to exit...")
            sys.exit(1)

    # API key status
    if detect_api_key():
        print("[READY] API key detected — real model calls enabled")
    else:
        print("[NOTE] No API key — features will use local rule-based fallback")
        print("       To enable real calls, create webapp/.env.local with ZHIPU_API_KEY=...")

    # Kill leftover dev server
    if port_in_use():
        print("[CLEANUP] Found something on port 3000 — trying to free it...")
        try:
            netstat = subprocess.run(["netstat", "-ano"], capture_output=True, text=True)
            for line in netstat.stdout.splitlines():
                if ":3000" in line and "LISTENING" in line:
                    pid = line.strip().split()[-1]
                    subprocess.run(["taskkill", "/f", "/pid", pid], capture_output=True)
                    print(f"  killed PID {pid}")
                    time.sleep(1)
                    break
        except Exception as e:
            print(f"  cleanup failed ({e}) — continuing anyway")

    # Start dev server (keep this process alive)
    print("\n[START] Running `npm run dev` in webapp/ ...")
    print("         Waiting for http://localhost:3000/chat to become ready...\n")

    dev = subprocess.Popen(
        ["npm.cmd", "run", "dev"],
        cwd=str(APP_DIR),
        shell=False,
    )

    try:
        if wait_for_http("/chat", timeout=90):
            print("[READY] Dev server is up. Opening browser...\n")
            webbrowser.open("http://localhost:3000/chat")
        else:
            print("[WARN] Dev server did not become ready within 90s.")
            print("       The process may still be starting — open http://localhost:3000/chat manually.\n")

        # Keep this process alive — Ctrl+C stops the dev server too
        dev.wait()
    except KeyboardInterrupt:
        print("\n[STOP] Shutting down dev server...")
        dev.terminate()
        try:
            dev.wait(timeout=5)
        except subprocess.TimeoutExpired:
            dev.kill()
    finally:
        print("[DONE] Goodbye.")


if __name__ == "__main__":
    main()
