"""Allowlisted sprites with DNS-pinned HTTPS, no redirects and bounded reads."""
import asyncio
import http.client
import ipaddress
import socket
import ssl
from io import BytesIO
from pathlib import Path
from PIL import Image
from fastapi import HTTPException
from fastapi.responses import FileResponse, Response

ROOT = Path(__file__).resolve().parents[2]
LOCAL_NAMES = {"naruto": "naruto", "bot-neo": "bot-neo", "anya": "anya", "anya-forger": "anya"}
SLUGS = frozenset({*LOCAL_NAMES, "goku", "gojo", "pikachu", "bakugo", "gaara", "ichigo"})
REMOTE_HOSTS = frozenset({"sprites.shimejis.xyz"})
MAX_BYTES = 1024 * 1024


def contained(root, *parts):
    root = root.resolve()
    path = root.joinpath(*parts).resolve()
    if not path.is_relative_to(root):
        raise HTTPException(400, "Invalid sprite path")
    return path


def fetch_remote(host, path):
    if host not in REMOTE_HOSTS:
        raise ValueError("Remote host is not allowed")
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(row[4][0]).is_global for row in addresses):
        raise ValueError("Remote address is not public")
    # Connect to the checked literal address; TLS still verifies the allowlisted
    # hostname. No second DNS lookup and no automatic redirects are possible.
    address = addresses[0][4][0]
    connection = http.client.HTTPSConnection(host, timeout=4, context=ssl.create_default_context())
    try:
        raw = socket.create_connection((address, 443), timeout=4)
        try:
            connection.sock = connection._context.wrap_socket(raw, server_hostname=host)
        except BaseException:
            raw.close()
            raise
        connection.request("GET", path, headers={"Referer": "https://shimejis.xyz/"})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("Remote response refused")
        data = response.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("Sprite too large")
        with Image.open(BytesIO(data)) as image:
            if image.format != "PNG" or image.width * image.height > 4_000_000:
                raise ValueError("Invalid sprite")
            image.verify()
        return data
    finally:
        connection.close()


async def sprite(slug: str, frame: int):
    if slug not in SLUGS or not 1 <= frame <= 64:
        raise HTTPException(400, "Invalid sprite selection")
    root = ROOT / "frontend/public/images/mascots"
    name = LOCAL_NAMES.get(slug, slug)
    for extension in ("svg", "png"):
        path = contained(root, name, f"shime{frame}.{extension}")
        if path.is_file():
            return FileResponse(path, media_type="image/svg+xml" if extension == "svg" else "image/png")
    try:
        data = await asyncio.wait_for(asyncio.to_thread(
            fetch_remote, "sprites.shimejis.xyz", f"/directory/{slug}/img/shime{frame}.png",
        ), timeout=6)
        return Response(data, media_type="image/png", headers={"Cache-Control": "public, max-age=3600"})
    except Exception as exc:
        raise HTTPException(404, "Sprite unavailable") from exc
