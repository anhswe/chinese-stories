"""Shared library for the Vercel deployment. The local server.py process is not used here."""

import json
import os
from http.server import BaseHTTPRequestHandler
from pathlib import Path

from vercel.blob import BlobCredentialsError, BlobNotFoundError
from vercel.blob import sync as blob

PATHNAME = "stories.json"
MAX_BYTES = 4_500_000
LOCAL_COPY = Path(__file__).resolve().parent.parent / "stories.json"
ACCESS = os.environ.get("BLOB_ACCESS", "private")
if ACCESS not in ("private", "public"):
    ACCESS = "private"


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            body = read_store()
        except BlobCredentialsError:
            self.send_json(503, b'{"error":"blob"}')
            return
        self.send_json(200, body)

    def do_PUT(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length < 0 or length > MAX_BYTES:
            self.send_json(413, b"")
            return
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
            stories = data.get("stories")
            if not isinstance(stories, list):
                raise ValueError("stories")
            save_store(stories)
        except BlobCredentialsError:
            self.send_json(503, b"")
            return
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError):
            self.send_json(400, b"")
            return
        self.send_json(204, b"")

    def send_json(self, status, body):
        self.send_response(status)
        if body:
            self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)


def save_store(stories):
    payload = json.dumps({"stories": stories}, ensure_ascii=False).encode("utf-8")
    blob.put_blob(
        PATHNAME,
        payload,
        access=ACCESS,
        content_type="application/json",
        allow_overwrite=True,
        cache_control_max_age=60,
    )


def read_store():
    try:
        return blob.get_blob(PATHNAME, access=ACCESS).body
    except BlobNotFoundError:
        bundled = bundled_stories()
        if bundled is None:
            return b'{"stories":null}'
        save_store(json.loads(bundled.decode("utf-8"))["stories"])
        return bundled


def bundled_stories():
    if not LOCAL_COPY.is_file():
        return None
    try:
        data = json.loads(LOCAL_COPY.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return None
    stories = data.get("stories") if isinstance(data, dict) else None
    if not isinstance(stories, list):
        return None
    return json.dumps({"stories": stories}, ensure_ascii=False).encode("utf-8")
