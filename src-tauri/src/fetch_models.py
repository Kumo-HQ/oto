"""Download only the pinned files used for inference."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
import shutil
import time
import urllib.request

SOURCE = "https://raw.githubusercontent.com/AMAAI-Lab/Music2Emotion/c5f7984f78d9928b841f25bd05a47377c12c58ca/"
MERT = "https://huggingface.co/m-a-p/MERT-v1-95M/resolve/12af15fef9d0ac838c3f475bfbbf26d2060dd4f5/"
files = json.loads(Path("analyzer-files.json").read_text())


def valid(path, expected):
    if not path.is_file():
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == expected


def download(name):
    path = Path("Music2Emotion") / name
    if valid(path, files[name]):
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    url = MERT + path.name if name.startswith("mert95/") else SOURCE + name
    part = path.with_suffix(path.suffix + ".part")
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=120) as response, part.open("wb") as out:
                shutil.copyfileobj(response, out, 1024 * 1024)
            if not valid(part, files[name]):
                raise ValueError("Checksum mismatch for " + name)
            part.replace(path)
            return
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


print("Downloading Music2Emo", flush=True)
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    list(pool.map(download, [name for name in files if not name.startswith("mert95/")]))
print("Downloading MERT audio model", flush=True)
with concurrent.futures.ThreadPoolExecutor(3) as pool:
    list(pool.map(download, [name for name in files if name.startswith("mert95/")]))
print("Checking analyzer", flush=True)
import imageio_ffmpeg, torch, torchaudio, transformers, librosa, music21, mir_eval, hydra, pytorch_lightning
