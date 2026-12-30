"""Check Oto's pinned Python dependencies before starting Music2Emo."""
import importlib.metadata as metadata
import importlib.util
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import time

MODULES = {
    "antlr4-python3-runtime": "antlr4", "hydra-core": "hydra",
    "pillow": "PIL", "pyyaml": "yaml", "fonttools": "fontTools",
    "python-dateutil": "dateutil", "scikit-learn": "sklearn",
}


def missing(pins):
    installed = {re.sub(r"[-_.]+", "-", name).lower()
                 for dist in metadata.distributions() if (name := dist.name)}
    result = []
    for pin in pins:
        name = pin.split("==")[0].lower().replace("_", "-")
        module = MODULES.get(name, name.replace("-", "_"))
        if name not in installed or importlib.util.find_spec(module) is None:
            result.append(pin)
    return result


def check(pins, bootstrap, repair):
    repair = repair.resolve()
    packages = repair / "packages"
    sys.path.insert(0, str(packages))
    needed = missing(pins)
    if not needed:
        return
    # Keep PyTorch and TorchAudio on matching builds in the private overlay.
    pair = [p for p in pins if p.startswith(("torch==", "torchaudio=="))]
    if any(p in needed for p in pair):
        needed = [p for p in needed if p not in pair] + pair
    repair.mkdir(exist_ok=True)
    failed = repair / "failed"
    if failed.exists() and 0 <= time.time() - failed.stat().st_mtime < 300:
        raise SystemExit(2)
    with (repair / "repair.log").open("w", encoding="utf8") as log:
        print("Missing", *needed, file=log, flush=True)
        try:
            windows = sys.platform == "win32"
            shell = ([str(Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"),
                      "-NoProfile", "-NonInteractive", "-Command"] if windows else ["/bin/sh", "-c"])
            env = dict(os.environ, OTO_TOOLS_ONLY="1", UV_NO_CONFIG="1",
                       UV_CACHE_DIR=str(repair / "cache"), UV_HTTP_TIMEOUT="30")
            def run(cmd):
                subprocess.run(cmd, cwd=repair, env=env, stdout=log, stderr=subprocess.STDOUT,
                               stdin=subprocess.DEVNULL, check=True, timeout=300,
                               creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            # Use the same hash-verified installer as first-time setup.
            run(shell + [bootstrap])
            cmd = [str(repair / ("uv.exe" if windows else "uv")), "pip", "install",
                   "--python", sys.executable, "--target", str(packages),
                   "--reinstall", "--no-deps", "--link-mode", "copy"]
            if windows and any(p.startswith(("torch==", "torchaudio==")) for p in needed):
                cmd += ["--index", "https://download.pytorch.org/whl/cpu"]
            run(cmd + needed)
            importlib.invalidate_caches()
            if missing(pins):
                raise RuntimeError("Incomplete repair")
        except Exception as exc:
            print(type(exc).__name__, file=log)
            failed.touch()
            raise SystemExit(1)
        failed.unlink(missing_ok=True)
        print("Repair verified", file=log)


if __name__ == "__main__":
    version = "2.6.0+cpu" if sys.platform == "win32" else (
        "2.2.2" if platform.machine() == "x86_64" else "2.6.0")
    pins = sys.argv[1].splitlines() + ["torch==" + version, "torchaudio==" + version]
    check(pins, sys.argv[2], Path("repair"))
