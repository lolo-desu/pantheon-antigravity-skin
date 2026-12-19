#!/usr/bin/env python3
"""Pantheon 8 × Lutris Skin — Zero-ASAR CDP sidecar injector for Antigravity.

Pure Python 3 standard library. Watches skin.css / skin.js / config.json and
injects into every local Antigravity Hub page target discovered via
~/.config/Antigravity/DevToolsActivePort. Cleans up completely on SIGTERM/SIGINT.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import signal
import socket
import struct
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

PLUGIN_ROOT = Path(__file__).resolve().parents[2]
CONFIG_PATH = PLUGIN_ROOT / "config.json"
CSS_PATH = PLUGIN_ROOT / "skin.css"
JS_PATH = PLUGIN_ROOT / "skin.js"
ZH_DICT_PATH = PLUGIN_ROOT / "i18n" / "zh-CN.json"
ZH_RT_PATH = PLUGIN_ROOT / "i18n" / "zh-cn-runtime.js"
DEVTOOLS_PORT_FILE = Path(os.path.expanduser("~/.config/Antigravity/DevToolsActivePort"))
STYLE_ID = "pantheon-lutris-css"

_STOP = False


def _handle_stop(signum: int, _frame: Any) -> None:
    global _STOP
    _STOP = True


def load_config() -> dict[str, Any]:
    defaults: dict[str, Any] = {
        "enabled": True,
        "mode": "auto",
        "accent": "steel",
        "lutrisSearchBar": True,
        "tactileHeaderButtons": True,
        "recessedSidebarSelection": True,
        "overridePrismChrome": True,
        "useSystemFonts": True,
        "zhCN": True,
        "pollIntervalSec": 1.2,
    }
    try:
        data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            defaults.update(data)
    except (OSError, json.JSONDecodeError):
        pass
    return defaults


def read_devtools_port() -> int | None:
    try:
        first = DEVTOOLS_PORT_FILE.read_text(encoding="utf-8").splitlines()[0].strip()
        port = int(first)
        return port if 1 <= port <= 65535 else None
    except (OSError, IndexError, ValueError):
        return None


def list_hub_targets(port: int) -> list[dict[str, Any]]:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2.5) as resp:
            items = json.loads(resp.read().decode("utf-8", errors="replace"))
    except (OSError, urllib.error.URLError, json.JSONDecodeError):
        return []
    targets: list[dict[str, Any]] = []
    for item in items:
        if item.get("type") != "page":
            continue
        url = str(item.get("url") or "")
        if not (url.startswith("https://127.0.0.1:") or url.startswith("http://127.0.0.1:")):
            continue
        if item.get("webSocketDebuggerUrl"):
            targets.append(item)
    return targets


class SimpleCDP:
    """Minimal single-request RFC 6455 WebSocket client for localhost CDP."""

    def __init__(self, port: int, ws_url: str, timeout: float = 4.0) -> None:
        ws_path = "/" + ws_url.split("/", 3)[3]
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        self.sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {ws_path} HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise ConnectionError("CDP handshake closed")
            buf += chunk
        self._buf = buf.split(b"\r\n\r\n", 1)[1]
        self._next_id = 1

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass

    def __enter__(self) -> "SimpleCDP":
        return self

    def __exit__(self, *_exc: Any) -> None:
        self.close()

    def _send_text(self, text: str) -> None:
        data = text.encode("utf-8")
        n = len(data)
        hdr = bytearray([0x81])
        if n < 126:
            hdr.append(0x80 | n)
        elif n < 65536:
            hdr.append(0x80 | 126)
            hdr.extend(struct.pack("!H", n))
        else:
            hdr.append(0x80 | 127)
            hdr.extend(struct.pack("!Q", n))
        mask = os.urandom(4)
        hdr.extend(mask)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
        self.sock.sendall(bytes(hdr) + masked)

    def _recv_exact(self, count: int) -> bytes:
        while len(self._buf) < count:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise ConnectionError("CDP socket closed")
            self._buf += chunk
        out = self._buf[:count]
        self._buf = self._buf[count:]
        return out

    def call(self, method: str, params: dict[str, Any] | None = None) -> Any:
        msg_id = self._next_id
        self._next_id += 1
        payload = {"id": msg_id, "method": method}
        if params:
            payload["params"] = params
        self._send_text(json.dumps(payload))
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            raw = self._recv_exact(length)
            if opcode == 0x8:
                raise ConnectionError("CDP closed by peer")
            if opcode == 0x9:
                # pong
                hdr = bytearray([0x8A, 0x80 | len(raw)])
                mask = os.urandom(4)
                hdr.extend(mask)
                self.sock.sendall(bytes(hdr) + bytes(b ^ mask[i & 3] for i, b in enumerate(raw)))
                continue
            if opcode != 0x1:
                continue
            resp = json.loads(raw.decode("utf-8", errors="replace"))
            if resp.get("id") == msg_id:
                if "error" in resp:
                    raise RuntimeError(f"CDP error: {resp['error']}")
                return resp.get("result")

    def evaluate(self, expression: str) -> Any:
        res = self.call("Runtime.evaluate", {"expression": expression, "returnByValue": True})
        if isinstance(res, dict) and "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return (res or {}).get("result", {}).get("value")


def build_inject_js(css_text: str, js_text: str, cfg: dict[str, Any], stamp: str, zh_dict_text: str = "", zh_rt_text: str = "") -> str:
    css_json = json.dumps(css_text, ensure_ascii=False)
    cfg_json = json.dumps(cfg, ensure_ascii=False)
    stamp_json = json.dumps(stamp)
    zh_enabled_json = "true" if (cfg.get("enabled", True) and cfg.get("zhCN", True) and zh_dict_text and zh_rt_text) else "false"
    zh_dict_literal = zh_dict_text if zh_dict_text else "null"
    zh_block = ""
    if zh_rt_text:
        zh_block = f"""
  const __PL_ZH_ENABLED__ = {zh_enabled_json};
  const __PL_ZH_DICT__ = {zh_dict_literal};
  const __zhRes = (function() {{
    const __runZh = {zh_rt_text.strip().rstrip(';')};
    return __runZh;
  }})();
"""
    return f"""
(() => {{
  const css = {css_json};
  const stamp = {stamp_json};
  const __PL_CONFIG__ = {cfg_json};
  let el = document.getElementById({json.dumps(STYLE_ID)});
  if (!__PL_CONFIG__.enabled) {{
    if (window.__pantheonZhCN && window.__pantheonZhCN.teardown) {{
      window.__pantheonZhCN.teardown();
      delete window.__pantheonZhCN;
    }}
    if (window.__pantheonLutris && window.__pantheonLutris.teardown) {{
      window.__pantheonLutris.teardown();
    }} else if (el) {{
      el.remove();
    }}
    return {{ applied: false, reason: 'disabled' }};
  }}
  if (!el) {{
    el = document.createElement('style');
    el.id = {json.dumps(STYLE_ID)};
    el.setAttribute('data-pantheon-lutris-owned', '1');
  }}
  if (el.getAttribute('data-pl-stamp') !== stamp || el.textContent !== css) {{
    el.textContent = css;
    el.setAttribute('data-pl-stamp', stamp);
  }}
  // Keep our <style> as the final element in <head> so cascade stays crisp
  if (document.head && document.head.lastElementChild !== el) {{
    document.head.appendChild(el);
  }}
  const __skinRes = (function() {{
    const __run = {js_text.strip().rstrip(';')};
    return __run;
  }})();
  {zh_block}
  return Object.assign({{}}, __skinRes, {{ zhCN: {zh_enabled_json} }});
}})()
"""


def build_remove_js() -> str:
    return f"""
(() => {{
  if (window.__pantheonZhCN && typeof window.__pantheonZhCN.teardown === 'function') {{
    window.__pantheonZhCN.teardown();
    delete window.__pantheonZhCN;
  }}
  if (window.__pantheonLutris && typeof window.__pantheonLutris.teardown === 'function') {{
    window.__pantheonLutris.teardown();
    delete window.__pantheonLutris;
  }} else {{
    const el = document.getElementById({json.dumps(STYLE_ID)});
    if (el) el.remove();
    const s = document.getElementById('pl-lutris-search');
    if (s) s.remove();
  }}
  return {{ removed: true }};
}})()
"""


def assets_signature() -> tuple[int, int, int, int, int]:
    def mtime(p: Path) -> int:
        try:
            return p.stat().st_mtime_ns
        except OSError:
            return 0
    return (mtime(CONFIG_PATH), mtime(CSS_PATH), mtime(JS_PATH), mtime(ZH_DICT_PATH), mtime(ZH_RT_PATH))


def load_assets() -> tuple[str, str, dict[str, Any], str, str, str]:
    sig = assets_signature()
    cfg = load_config()
    css_text = CSS_PATH.read_text(encoding="utf-8") if CSS_PATH.exists() else ""
    js_text = JS_PATH.read_text(encoding="utf-8") if JS_PATH.exists() else ""
    zh_dict_text = ZH_DICT_PATH.read_text(encoding="utf-8") if (cfg.get("zhCN", True) and ZH_DICT_PATH.exists()) else ""
    zh_rt_text = ZH_RT_PATH.read_text(encoding="utf-8") if ZH_RT_PATH.exists() else ""
    stamp = "-".join(str(x) for x in sig)
    return stamp, css_text, cfg, js_text, zh_dict_text, zh_rt_text


def inject_all(port: int, stamp: str, css_text: str, js_text: str, cfg: dict[str, Any], zh_dict_text: str = "", zh_rt_text: str = "") -> list[dict[str, Any]]:
    results = []
    expr = build_inject_js(css_text, js_text, cfg, stamp, zh_dict_text, zh_rt_text)
    for target in list_hub_targets(port):
        try:
            with SimpleCDP(port, target["webSocketDebuggerUrl"], timeout=8.0) as cdp:
                val = cdp.evaluate(expr)
                results.append({"title": target.get("title", ""), "result": val})
        except Exception as exc:  # noqa: BLE001
            results.append({"title": target.get("title", ""), "error": str(exc)})
    return results


def remove_all(port: int) -> list[dict[str, Any]]:
    results = []
    expr = build_remove_js()
    for target in list_hub_targets(port):
        try:
            with SimpleCDP(port, target["webSocketDebuggerUrl"]) as cdp:
                val = cdp.evaluate(expr)
                results.append({"title": target.get("title", ""), "result": val})
        except Exception as exc:  # noqa: BLE001
            results.append({"title": target.get("title", ""), "error": str(exc)})
    return results


def needs_inject(port: int, stamp: str) -> list[dict[str, Any]]:
    pending: list[dict[str, Any]] = []
    check_js = (
        f"(() => {{ const el = document.getElementById({json.dumps(STYLE_ID)}); "
        f"const ok = Boolean(el && el.getAttribute('data-pl-stamp') === {json.dumps(stamp)} "
        f"&& document.documentElement.getAttribute('data-pantheon-lutris') === 'on' "
        f"&& document.head && document.head.lastElementChild === el); "
        f"return ok; }})()"
    )
    for target in list_hub_targets(port):
        try:
            with SimpleCDP(port, target["webSocketDebuggerUrl"]) as cdp:
                if not cdp.evaluate(check_js):
                    pending.append(target)
        except Exception:  # noqa: BLE001
            continue
    return pending


def capture_screenshot(port: int, out_path: Path) -> None:
    targets = list_hub_targets(port)
    if not targets:
        raise RuntimeError("No Antigravity Hub page target found")
    with SimpleCDP(port, targets[0]["webSocketDebuggerUrl"], timeout=10.0) as cdp:
        res = cdp.call("Page.captureScreenshot", {"format": "png", "fromSurface": True})
        data = base64.b64decode(res["data"])
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(data)


def run_daemon() -> int:
    signal.signal(signal.SIGTERM, _handle_stop)
    signal.signal(signal.SIGINT, _handle_stop)
    last_sig = (0, 0, 0, 0, 0)
    css_text = ""
    js_text = ""
    zh_dict_text = ""
    zh_rt_text = ""
    cfg: dict[str, Any] = {}
    stamp = ""

    while not _STOP:
        sig = assets_signature()
        if sig != last_sig:
            last_sig = sig
            stamp, css_text, cfg, js_text, zh_dict_text, zh_rt_text = load_assets()
            port = read_devtools_port()
            if port:
                if cfg.get("enabled", True):
                    inject_all(port, stamp, css_text, js_text, cfg, zh_dict_text, zh_rt_text)
                else:
                    remove_all(port)
        else:
            port = read_devtools_port()
            if port and cfg.get("enabled", True):
                for target in needs_inject(port, stamp):
                    try:
                        with SimpleCDP(port, target["webSocketDebuggerUrl"], timeout=8.0) as cdp:
                            cdp.evaluate(build_inject_js(css_text, js_text, cfg, stamp, zh_dict_text, zh_rt_text))
                    except Exception:  # noqa: BLE001
                        continue
        sleep_s = max(0.5, float(cfg.get("pollIntervalSec", 1.2) or 1.2))
        deadline = time.monotonic() + sleep_s
        while not _STOP and time.monotonic() < deadline:
            time.sleep(0.15)

    # Clean teardown on shutdown so disabling the plugin restores Antigravity immediately
    port = read_devtools_port()
    if port:
        remove_all(port)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Pantheon 8 × Lutris Antigravity Skin Injector")
    parser.add_argument("--once", action="store_true", help="Inject once and exit")
    parser.add_argument("--remove", action="store_true", help="Remove injected skin and exit")
    parser.add_argument("--status", action="store_true", help="Show active skin status")
    parser.add_argument("--screenshot", metavar="PATH", help="Capture Hub screenshot to PNG")
    args = parser.parse_args()

    port = read_devtools_port()
    if args.status:
        cfg = load_config()
        print(json.dumps({"devtoolsPort": port, "config": cfg}, indent=2, ensure_ascii=False))
        if port:
            check = (
                f"(() => ({{ active: document.documentElement.getAttribute('data-pantheon-lutris') === 'on', "
                f"mode: document.documentElement.getAttribute('data-pl-mode'), "
                f"accent: document.documentElement.getAttribute('data-pl-accent'), "
                f"searchMounted: Boolean(document.getElementById('pl-lutris-search')), "
                f"stylePresent: Boolean(document.getElementById({json.dumps(STYLE_ID)})) }}))()"
            )
            for t in list_hub_targets(port):
                try:
                    with SimpleCDP(port, t["webSocketDebuggerUrl"]) as cdp:
                        print(f"Target: {t.get('title','')[:40]} -> {cdp.evaluate(check)}")
                except Exception as exc:  # noqa: BLE001
                    print(f"Target error: {exc}")
        return 0

    if args.remove:
        if not port:
            print("No DevToolsActivePort found", file=sys.stderr)
            return 1
        print(json.dumps(remove_all(port), indent=2, ensure_ascii=False))
        return 0

    if args.screenshot:
        if not port:
            print("No DevToolsActivePort found", file=sys.stderr)
            return 1
        capture_screenshot(port, Path(args.screenshot))
        print(f"Saved screenshot to {args.screenshot}")
        return 0

    if args.once:
        if not port:
            print("No DevToolsActivePort found", file=sys.stderr)
            return 1
        stamp, css_text, cfg, js_text, zh_dict_text, zh_rt_text = load_assets()
        print(json.dumps(inject_all(port, stamp, css_text, js_text, cfg, zh_dict_text, zh_rt_text), indent=2, ensure_ascii=False))
        return 0

    return run_daemon()


if __name__ == "__main__":
    raise SystemExit(main())
