import errno
import http.server
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser

PORT = 8000
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
MAX_POST_BYTES = 1_048_576  # 1 MiB
MAX_AI_POST_BYTES = 4_194_304  # 4 MiB for large bulk prompts
GROQ_MODELS = ("openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b")
_ALLOWED_ORIGIN_RE = re.compile(
    r"^(?:http://(?:localhost|127\.0\.0\.1)(?::\d+)?|(?:chrome|moz)-extension://[^/\s]+)$"
)


def _load_env_groq_keys():
    """Load Groq API keys from .env in DIRECTORY or process environment."""
    keys = []
    seen = set()

    def _add_raw(raw_val):
        for part in re.split(r"[\s,;]+", raw_val or ""):
            k = part.strip().strip('"').strip("'")
            if k and k not in seen:
                seen.add(k)
                keys.append(k)

    env_path = os.path.join(DIRECTORY, ".env")
    if os.path.isfile(env_path):
        try:
            with open(env_path, "r", encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    name, val = line.split("=", 1)
                    if name.strip() in ("GROQ_API_KEYS", "GROQ_API_KEY"):
                        _add_raw(val)
        except OSError:
            pass

    for env_name in ("GROQ_API_KEYS", "GROQ_API_KEY"):
        _add_raw(os.environ.get(env_name, ""))

    return keys


def _split_text_chunks(raw_text, max_chars=22000):
    """Split large bulk text into chunks at block boundaries (never mid-heading)."""
    text = raw_text.replace("\r\n", "\n")
    if len(text) <= max_chars:
        return [text]
    boundary_re = re.compile(
        r"(?:📱[ \t]*(?:Short|Episode)|(?:\n|^)[ \t]*(?:#+[ \t]*)?(?:[^\w\s]{1,3}[ \t]*)?(?:Episode|Short|Prompt|Topic)[ \t]*#?[ \t]*\d+[ \t]*[:\-—])",
        re.IGNORECASE,
    )
    chunks = []
    start = 0
    n = len(text)
    while start < n:
        end = min(start + max_chars, n)
        if end < n:
            search_lo = start + max_chars // 2
            cut = -1
            # Prefer cutting right before a Short/Episode/Prompt marker
            for m in boundary_re.finditer(text, search_lo, end):
                cut = m.start()
                if text[cut] == "\n":
                    cut += 1
            if cut <= start:
                cut = text.rfind("\n\n", search_lo, end)
                if cut != -1:
                    cut += 2
            if cut <= start:
                cut = text.rfind("\n", search_lo, end)
                if cut != -1:
                    cut += 1
            if cut > start:
                end = cut
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        start = end
    return chunks or [text]


def _extract_json_items(raw_content):
    """Parse JSON from AI output, tolerating code fences and wrapper objects."""
    txt = (raw_content or "").strip()
    if txt.startswith("```"):
        txt = re.sub(r"^```[a-zA-Z0-9_-]*\s*", "", txt)
        txt = re.sub(r"\s*```$", "", txt).strip()
    parsed = json.loads(txt)
    if isinstance(parsed, dict):
        for key in ("items", "prompts", "episodes", "shorts", "data", "result"):
            val = parsed.get(key)
            if isinstance(val, list):
                return val
        raise ValueError("AI JSON object did not contain an items array")
    if isinstance(parsed, list):
        return parsed
    raise ValueError("AI response was not a JSON array or object")


def _call_groq_chunk(chunk_text, api_keys):
    """Call Groq chat completions with automatic key rotation and model fallback."""
    system_msg = (
        "You are a precise text segmentation assistant. "
        "Return ONLY valid JSON with key \"items\"."
    )
    user_msg = (
        "Identify EVERY single short, episode, or prompt block in the text below. "
        "Do NOT merge multiple prompts together and do NOT skip any block.\n"
        "Return strictly a JSON object in this format:\n"
        "{\n"
        '  "items": [\n'
        "    {\n"
        '      "number": 1,\n'
        '      "title": "Short 1: ... or Episode 1: ... or concise title",\n'
        '      "unique_heading": "exact verbatim first line where this block starts in the text"\n'
        "    }\n"
        "  ]\n"
        "}\n\n"
        "Text to analyze:\n"
        f"{chunk_text}"
    )

    last_err = "No Groq API keys available"
    for model in GROQ_MODELS:
        for idx, key in enumerate(api_keys, start=1):
            payload = {
                "model": model,
                "temperature": 0.1,
                "max_tokens": 8192,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_msg},
                    {"role": "user", "content": user_msg},
                ],
            }
            req = urllib.request.Request(
                "https://api.groq.com/openai/v1/chat/completions",
                data=json.dumps(payload).encode("utf-8"),
                headers={
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                    "User-Agent": "NotebookLM-Studio/1.0",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
                items = _extract_json_items(content)
                if items:
                    return items, model
                last_err = f"Groq ({model}, key #{idx}) returned empty items"
            except urllib.error.HTTPError as exc:
                err_body = exc.read().decode("utf-8", errors="replace")
                try:
                    err_msg = json.loads(err_body).get("error", {}).get("message") or err_body
                except Exception:
                    err_msg = err_body or exc.reason
                last_err = f"Groq HTTP {exc.code} (key #{idx}, {model}): {err_msg}"
                continue
            except Exception as exc:
                last_err = f"Groq error (key #{idx}, {model}): {exc}"
                continue

    raise RuntimeError(last_err)


def _call_gemini_chunk(chunk_text, api_keys):
    """Call Gemini generateContent with key rotation."""
    prompt = (
        "Identify every single short/episode/prompt block in the text.\n"
        "Return strictly a valid JSON array of objects:\n"
        '[{"number": 1, "title": "Short X: ... or Episode X: ...", '
        '"unique_heading": "exact verbatim first line where this block begins"}]'
    )
    last_err = "No Gemini API keys available"
    for idx, key in enumerate(api_keys, start=1):
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": f"{prompt}\n\nHere is the raw text to analyze:\n{chunk_text}"}],
                }
            ],
            "generationConfig": {
                "temperature": 0.1,
                "responseMimeType": "application/json",
                "thinkingConfig": {"thinkingBudget": 0},
                "maxOutputTokens": 8192,
            },
        }
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={key}"
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw_json = data.get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
            items = _extract_json_items(raw_json)
            if items:
                return items, "gemini-2.5-flash"
            last_err = f"Gemini (key #{idx}) returned empty items"
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            try:
                err_msg = json.loads(err_body).get("error", {}).get("message") or err_body
            except Exception:
                err_msg = err_body or exc.reason
            last_err = f"Gemini HTTP {exc.code} (key #{idx}): {err_msg}"
            continue
        except Exception as exc:
            last_err = f"Gemini error (key #{idx}): {exc}"
            continue
    raise RuntimeError(last_err)


def _run_ai_split(raw_text, user_api_key=""):
    """Split raw_text into prompt items using user keys or .env Groq keys."""
    user_keys = [
        k.strip().strip('"').strip("'")
        for k in re.split(r"[\s,;]+", user_api_key or "")
        if k.strip()
    ]
    groq_keys = [k for k in user_keys if k.startswith("gsk_")]
    gemini_keys = [k for k in user_keys if not k.startswith("gsk_")]
    env_groq_keys = _load_env_groq_keys()

    if groq_keys:
        provider = "groq"
        active_keys = groq_keys + [k for k in env_groq_keys if k not in groq_keys]
    elif gemini_keys:
        provider = "gemini"
        active_keys = gemini_keys
    elif env_groq_keys:
        provider = "groq"
        active_keys = env_groq_keys
    else:
        raise ValueError("Koi API key nahi mili. .env mein GROQ_API_KEYS daalein ya UI mein key save karein.")

    chunks = _split_text_chunks(raw_text)
    all_items = []
    used_model = ""
    for chunk in chunks:
        if provider == "groq":
            items, used_model = _call_groq_chunk(chunk, active_keys)
        else:
            try:
                items, used_model = _call_gemini_chunk(chunk, active_keys)
            except Exception:
                if env_groq_keys:
                    provider = "groq"
                    items, used_model = _call_groq_chunk(chunk, env_groq_keys)
                else:
                    raise
        all_items.extend(items)

    return {"ok": True, "provider": provider, "model": used_model, "items": all_items}


def _get_allowed_download_dirs():
    """Return normalized absolute paths for the user's Downloads directories."""
    dirs = [os.path.abspath(os.path.join(os.path.expanduser("~"), "Downloads"))]
    if os.name == "nt":
        try:
            import winreg

            subkeys = (
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders",
            )
            guid = "{374DE290-123F-4565-9164-39C4925E467B}"
            for subkey in subkeys:
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, subkey) as key:
                        val, _ = winreg.QueryValueEx(key, guid)
                        if isinstance(val, str) and val.strip():
                            expanded = os.path.abspath(os.path.expandvars(val.strip()))
                            if expanded not in dirs:
                                dirs.append(expanded)
                except OSError:
                    continue
        except ImportError:
            pass
    return dirs


def _is_within_dir(path, parent_dir):
    """Return True if path is located inside parent_dir."""
    norm_path = os.path.normcase(os.path.realpath(path))
    norm_parent = os.path.normcase(os.path.realpath(parent_dir))
    try:
        return os.path.commonpath([norm_parent, norm_path]) == norm_parent and norm_path != norm_parent
    except ValueError:
        return False


def _unique_dest_path(dest_dir, filename):
    """Return a non-colliding destination path inside dest_dir."""
    candidate = os.path.join(dest_dir, filename)
    if not os.path.exists(candidate):
        return candidate
    base, ext = os.path.splitext(filename)
    counter = 1
    while True:
        candidate = os.path.join(dest_dir, f"{base} ({counter}){ext}")
        if not os.path.exists(candidate):
            return candidate
        counter += 1


def _move_with_retry(src, dest_path, attempts=5):
    """Move src to dest_path, retrying briefly on transient Windows file locks (WinError 32)."""
    for attempt in range(attempts):
        try:
            shutil.move(src, dest_path)
            return
        except PermissionError as exc:
            winerr = getattr(exc, "winerror", None)
            is_lock = winerr == 32 or exc.errno in (errno.EACCES, errno.EBUSY)
            if not is_lock or attempt == attempts - 1:
                raise
            time.sleep(0.25 * (attempt + 1))


class LocalThreadingHTTPServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, SO_REUSEADDR allows a second server to bind the same active port.
    # Disable it so port failover (8000 -> 8001..8009) works reliably.
    allow_reuse_address = os.name != "nt"

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionAbortedError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        origin = (self.headers.get("Origin") or "").strip()
        if origin and _ALLOWED_ORIGIN_RE.match(origin):
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _origin_allowed(self):
        """Only the dashboard (localhost) and this extension may call the API.

        Browsers always send an Origin header for cross-origin fetches, so a
        random website cannot POST to this local server. Requests without an
        Origin header (curl / local tools) are still allowed — the server only
        listens on 127.0.0.1, so only this PC can reach it.
        NOTE: destDir is intentionally NOT restricted to Downloads — the
        Folder Chuno feature lets the user pick any folder (e.g. H:\\Videos).
        The Origin check above is the guard for /api/move-download.
        """
        origin = (self.headers.get("Origin") or "").strip()
        return (not origin) or bool(_ALLOWED_ORIGIN_RE.match(origin))

    def do_OPTIONS(self):
        if not self._origin_allowed():
            self._send_json(403, {"ok": False, "error": "Origin not allowed"})
            return
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        path_only = self.path.split("?", 1)[0]
        if path_only == "/api/ping":
            if not self._origin_allowed():
                self._send_json(403, {"ok": False, "error": "Origin not allowed"})
                return
            self._send_json(200, {"ok": True, "version": "7.10.6"})
            return
        if path_only == "/api/ai-status":
            if not self._origin_allowed():
                self._send_json(403, {"ok": False, "error": "Origin not allowed"})
                return
            env_keys = _load_env_groq_keys()
            self._send_json(200, {"ok": True, "groqConfigured": len(env_keys) > 0, "groqKeyCount": len(env_keys)})
            return
        if path_only == "/api/pick-folder":
            if not self._origin_allowed():
                self._send_json(403, {"ok": False, "error": "Origin not allowed"})
                return
            try:
                tk_code = (
                    "import tkinter as tk; from tkinter import filedialog; "
                    "r = tk.Tk(); r.withdraw(); r.attributes('-topmost', True); r.update(); "
                    "p = filedialog.askdirectory(title='NotebookLM Download Folder Chuno', parent=r); "
                    "r.destroy(); print(p or '')"
                )
                run_kwargs = {
                    "capture_output": True,
                    "text": True,
                    "timeout": 120,
                }
                if os.name == "nt":
                    run_kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                proc = subprocess.run([sys.executable, "-c", tk_code], **run_kwargs)
                if proc.returncode != 0:
                    err = (proc.stderr or "").strip() or f"Folder picker failed (exit {proc.returncode})"
                    self._send_json(500, {"ok": False, "error": err})
                    return
                folder = (proc.stdout or "").rstrip("\r\n")
                self._send_json(200, {"ok": True, "path": os.path.normpath(folder) if folder else ""})
            except Exception as e:
                self._send_json(500, {"ok": False, "error": str(e)})
            return
        super().do_GET()

    def do_POST(self):
        path_only = self.path.split("?", 1)[0]
        if path_only not in ("/api/move-download", "/api/ai-split"):
            self.send_error(404)
            return
        if not self._origin_allowed():
            self._send_json(403, {"ok": False, "error": "Origin not allowed"})
            return
        if path_only == "/api/ai-split":
            try:
                raw_len = (self.headers.get("Content-Length") or "").strip()
                try:
                    length = int(raw_len)
                except ValueError as exc:
                    raise ValueError("Invalid Content-Length") from exc
                if length <= 0 or length > MAX_AI_POST_BYTES:
                    raise ValueError(f"Content-Length must be between 1 and {MAX_AI_POST_BYTES} bytes")
                raw_body = self.rfile.read(length)
                data = json.loads(raw_body.decode("utf-8"))
                if not isinstance(data, dict):
                    raise ValueError("Request body must be a JSON object")
                raw_text = data.get("rawText")
                user_key = data.get("apiKey") or ""
                if not isinstance(raw_text, str) or not raw_text.strip():
                    raise ValueError("rawText is required")
                result = _run_ai_split(raw_text, user_key if isinstance(user_key, str) else "")
                self._send_json(200, result)
            except (ValueError, json.JSONDecodeError, UnicodeDecodeError) as e:
                self._send_json(400, {"ok": False, "error": str(e)})
            except Exception as e:
                self._send_json(502, {"ok": False, "error": str(e)})
            return
        try:
            raw_len = (self.headers.get("Content-Length") or "").strip()
            try:
                length = int(raw_len)
            except ValueError as exc:
                raise ValueError("Invalid Content-Length") from exc
            if length <= 0 or length > MAX_POST_BYTES:
                raise ValueError(f"Content-Length must be between 1 and {MAX_POST_BYTES} bytes")

            raw_body = self.rfile.read(length)
            data = json.loads(raw_body.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("Request body must be a JSON object")

            raw_src = data.get("src")
            raw_dest = data.get("destDir")
            raw_rel = data.get("relFolder")
            raw_new_name = data.get("newName")
            if not isinstance(raw_src, str) or not raw_src.strip():
                raise ValueError("Source path is required")

            src = os.path.abspath(raw_src.strip())
            if not os.path.isfile(src):
                raise ValueError("Source file not found")

            allowed_dirs = _get_allowed_download_dirs()
            matched_download_root = next((d for d in allowed_dirs if _is_within_dir(src, d)), None)
            if not matched_download_root:
                raise ValueError("Source must be inside Downloads")

            if isinstance(raw_dest, str) and raw_dest.strip():
                dest_dir = os.path.abspath(raw_dest.strip())
            elif isinstance(raw_rel, str) and raw_rel.strip():
                rel_parts = [
                    re.sub(r'[<>:"|?*\x00-\x1f]', "_", p.strip()).strip(". ")
                    for p in re.split(r"[/\\]+", raw_rel.strip())
                    if p.strip() and p.strip() not in (".", "..")
                ]
                rel_parts = [p for p in rel_parts if p]
                if not rel_parts:
                    raise ValueError("Invalid relative folder")
                dest_dir = os.path.abspath(os.path.join(matched_download_root, *rel_parts))
                if not _is_within_dir(dest_dir, matched_download_root):
                    raise ValueError("Relative folder escapes Downloads")
            else:
                raise ValueError("Destination directory is required")

            target_filename = os.path.basename(src)
            if isinstance(raw_new_name, str) and raw_new_name.strip():
                _, ext = os.path.splitext(target_filename)
                clean_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", raw_new_name.strip()).strip(". ")[:120]
                if clean_name:
                    target_filename = f"{clean_name}{ext}"

            os.makedirs(dest_dir, exist_ok=True)
            dest_path = _unique_dest_path(dest_dir, target_filename)
            _move_with_retry(src, dest_path)
            self._send_json(200, {"ok": True, "dest": dest_path})
        except (ValueError, json.JSONDecodeError, UnicodeDecodeError) as e:
            self._send_json(400, {"ok": False, "error": str(e)})
        except Exception as e:
            self._send_json(500, {"ok": False, "error": str(e)})


if __name__ == "__main__":
    httpd = None
    port = PORT
    # v4.5.0: bind to this PC only (127.0.0.1, not the whole network) and try the next
    # ports if 8000 is busy. The extension bridge works on any localhost port.
    for p in range(PORT, PORT + 10):
        try:
            httpd = LocalThreadingHTTPServer(("127.0.0.1", p), Handler)
            port = p
            break
        except OSError:
            print(f"Port {p} is busy, trying next...")
    if httpd is None:
        print("Could not find a free port between 8000-8009. Close the old dashboard window and try again.")
        raise SystemExit(1)
    with httpd:
        url = f"http://localhost:{port}"
        print("====================================================")
        print(f" NotebookLM Studio Dashboard running at: {url}")
        print(" NOTE: use the SAME address every time - your prompts are saved per address")
        print("       (they are also backed up inside the extension).")
        print("====================================================")
        try:
            webbrowser.open(url)
        except Exception:
            pass
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server...")
