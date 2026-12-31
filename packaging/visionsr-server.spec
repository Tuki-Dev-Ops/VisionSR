# PyInstaller spec for the shipped VisionSR backend.
#
#   python -m PyInstaller packaging/visionsr-server.spec --noconfirm --distpath dist

from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules

ROOT = Path(SPECPATH).parent  # noqa: F821 — SPECPATH is injected by PyInstaller

hidden = [
    *collect_submodules("uvicorn"),
    # uvicorn resolves these by string at runtime, so nothing imports them statically.
    "uvicorn.logging",
    "uvicorn.loops.auto",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan.on",
    "anyio._backends._asyncio",
]

datas = [
    # The recorded drives.
    (str(ROOT / "ai" / "configs"), "ai/configs"),
]

excludes = ["torch", "torchvision", "onnxruntime", "pytest", "ruff", "mypy", "tkinter"]

a = Analysis(  # noqa: F821
    [str(ROOT / "packaging" / "server_entry.py")],
    pathex=[str(ROOT), str(ROOT / "ai")],
    datas=datas,
    hiddenimports=hidden,
    hookspath=[],
    excludes=excludes,
    noarchive=False,
)

pyz = PYZ(a.pure)  # noqa: F821

exe = EXE(  # noqa: F821
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="visionsr-server",
    debug=False,
    strip=False,
    # UPX off: it corrupts some native DLLs, and the failure is a load error at runtime
    # that looks nothing like a packaging problem.
    upx=False,
    console=True,
)

# onedir, not onefile. A onefile build unpacks itself into a temp directory on *every*
# launch; the installer is what makes this one file to the user, and the app underneath
# should start in a second rather than thirty.
coll = COLLECT(  # noqa: F821
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="visionsr-server",
)
