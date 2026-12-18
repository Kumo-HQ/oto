"""Build Oto's drag-to-Applications disk image on macOS and verify the Finder layout."""
import subprocess
import sys
import tempfile
from pathlib import Path

from ds_store import DSStore

ASSETS = Path(__file__).resolve().parent
POSITIONS = {"Oto.app": (175, 207), "Applications": (585, 207)}
SIZE = (760, 568)


def check_layout(root):
    if (root / "Applications").readlink() != Path("/Applications"):
        raise ValueError("Incorrect Applications link")
    if not (root / ".background.tiff").is_file():
        raise ValueError("Missing Retina background")
    with DSStore.open(str(root / ".DS_Store"), "r") as store:
        options = store["."]["icvp"]
        if options["backgroundType"] != 2 or not options["backgroundImageAlias"]:
            raise ValueError("Finder background missing")
        if options["iconSize"] != 112 or "{760, 568}" not in store["."]["bwsp"]["WindowBounds"]:
            raise ValueError("Unexpected Finder dimensions")
        for name, point in POSITIONS.items():
            if tuple(store[name]["Iloc"]) != point:
                raise ValueError(f"Incorrect position for {name}")


def build(app, output):
    import dmgbuild

    dmgbuild.build_dmg(str(output), "Oto", settings={
        "size": "256m",
        "format": "UDZO",
        "filesystem": "HFS+",
        "files": [str(app)],
        "symlinks": {"Applications": "/Applications"},
        # Let Finder decide whether to show extensions. SetFile changes the signed bundle.
        "background": str(ASSETS / "background.png"),
        "window_rect": ((120, 120), SIZE),
        "icon_locations": POSITIONS,
        "icon_size": 112,
        "text_size": 14,
        "show_toolbar": False,
        "show_sidebar": False,
    })
    subprocess.run(["hdiutil", "verify", output], check=True)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp) / "Oto"
        subprocess.run(["hdiutil", "attach", "-readonly", "-nobrowse", "-mountpoint",
                        root, output], check=True)
        try:
            check_layout(root)
            subprocess.run(["codesign", "--verify", "--deep", "--strict",
                            root / "Oto.app"], check=True)
        finally:
            subprocess.run(["hdiutil", "detach", root], check=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
