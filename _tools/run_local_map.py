#!/usr/bin/env python3
"""
Local RTX 4060 CLI runner for Mapperatorinator (07-osu).

STRICT POLICY:
  All generated beatmaps are AI-generated via OliBomby/Mapperatorinator.
  Strictly for PRIVATE PERSONAL OFFLINE PLAY ONLY.
  DO NOT UPLOAD generated .osu/.osz files to osu! beatmap submission or any public platform.
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE_DIR = ROOT / "_engine" / "Mapperatorinator"
DEFAULT_OUT = ROOT / "_test_out"

AI_HEADER_COMMENT = (
    "// AI-GENERATED BEATMAP (OliBomby/Mapperatorinator) — "
    "STRICTLY FOR PRIVATE PERSONAL OFFLINE PLAY ONLY. "
    "DO NOT UPLOAD TO OSU! OR ANY PUBLIC PLATFORM.\n"
)
AI_TAGS = ["AI-Generated", "Mapperatorinator", "DO-NOT-UPLOAD", "Private-Play-Only"]


def find_ffmpeg_dir() -> str | None:
    shim_dir = ROOT / "_engine" / "_bin"
    if (shim_dir / "ffmpeg.exe").exists() and (shim_dir / "ffprobe.exe").exists():
        return str(shim_dir)
    if shutil.which("ffmpeg") and shutil.which("ffprobe"):
        return None
    # Fallback to imageio-ffmpeg binary installed in Python 3.9 or current env
    candidates = [
        Path(r"C:\Users\qixiang\AppData\Local\Programs\Python\Python39\Lib\site-packages\imageio_ffmpeg\binaries"),
        Path(sys.prefix) / "Lib" / "site-packages" / "imageio_ffmpeg" / "binaries",
    ]
    for d in candidates:
        if d.is_dir():
            exes = list(d.glob("ffmpeg*.exe"))
            if exes:
                shim_dir.mkdir(parents=True, exist_ok=True)
                shim = shim_dir / "ffmpeg.exe"
                if not shim.exists():
                    shutil.copy2(exes[0], shim)
                return str(shim_dir)
    return None


def stamp_osu_text(text: str) -> str:
    """Inject unmistakable AI-generated & DO-NOT-UPLOAD markers into a .osu file."""
    lines = text.splitlines(keepends=True)
    if not any("DO NOT UPLOAD" in ln for ln in lines[:5]):
        # Keep osu file format header on line 1, place AI warning immediately after
        if lines and lines[0].lstrip("\ufeff").startswith("osu file format"):
            lines.insert(1, AI_HEADER_COMMENT)
        else:
            lines.insert(0, AI_HEADER_COMMENT)

    out_lines = []
    has_tags = False
    for ln in lines:
        if ln.startswith("Version:"):
            val = ln.split(":", 1)[1].strip()
            if "[AI" not in val:
                val = f"{val} [AI - Private Only]"
            out_lines.append(f"Version:{val}\n")
        elif ln.startswith("Creator:"):
            val = ln.split(":", 1)[1].strip() or "Mapperatorinator"
            if "AI" not in val:
                val = f"{val} (AI - Private Only)"
            out_lines.append(f"Creator:{val}\n")
        elif ln.startswith("Tags:"):
            has_tags = True
            existing = ln.split(":", 1)[1].strip().split()
            for t in AI_TAGS:
                if t not in existing:
                    existing.append(t)
            out_lines.append("Tags:" + " ".join(existing) + "\n")
        else:
            out_lines.append(ln)

    if not has_tags:
        # Insert Tags under [Metadata] if absent
        final = []
        inserted = False
        for ln in out_lines:
            final.append(ln)
            if not inserted and ln.strip() == "[Metadata]":
                final.append("Tags:" + " ".join(AI_TAGS) + "\n")
                inserted = True
        out_lines = final

    return "".join(out_lines)


def stamp_output_artifact(path: Path) -> Path:
    if path.suffix.lower() == ".osu":
        txt = path.read_text(encoding="utf-8", errors="replace")
        path.write_text(stamp_osu_text(txt), encoding="utf-8")
        return path

    if path.suffix.lower() == ".osz":
        tmp_zip = path.with_suffix(".osz.tmp")
        with zipfile.ZipFile(path, "r") as zin, zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED) as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)
                if item.filename.lower().endswith(".osu"):
                    txt = data.decode("utf-8", errors="replace")
                    data = stamp_osu_text(txt).encode("utf-8")
                zout.writestr(item, data)
        tmp_zip.replace(path)
        return path

    return path


def main():
    parser = argparse.ArgumentParser(
        description="Local Mapperatorinator runner (STRICTLY PRIVATE PERSONAL PLAY ONLY — DO NOT UPLOAD)"
    )
    parser.add_argument("audio", help="Path to local .mp3 or .ogg audio file")
    parser.add_argument("--model", default="v32", choices=["v32", "v32-mini", "v31", "v30"], help="Inference config (default: v32)")
    parser.add_argument("--mode", default="standard", choices=["standard", "taiko", "ctb", "mania"], help="osu! gamemode")
    parser.add_argument("--difficulty", type=float, default=5.0, help="Target Star Rating (default: 5.0)")
    parser.add_argument("--year", type=int, default=2023, help="Simulated mapping year (2007-2023)")
    parser.add_argument("--mapper-id", type=int, default=-1, help="Optional ranked mapper user ID for style")
    parser.add_argument("--keycount", type=int, default=4, help="Keycount for mania mode (default: 4)")
    parser.add_argument("--hold-note-ratio", type=float, default=-1.0, help="Mania hold note ratio 0-1 (-1=auto)")
    parser.add_argument("--scroll-speed-ratio", type=float, default=-1.0, help="Mania/Taiko SV ratio 0-1 (-1=auto)")
    parser.add_argument("--od", type=float, default=-1.0, help="Overall Difficulty (-1=default)")
    parser.add_argument("--hp", type=float, default=-1.0, help="HP Drain Rate (-1=default)")
    parser.add_argument("--super-timing", action="store_true", help="Use super timing generator for tighter BPM lock")
    parser.add_argument("--timer-bpm-threshold", type=float, default=0.7, help="Super timing BPM change threshold (higher = steadier single BPM)")
    parser.add_argument("--title", default="", help="Optional song title metadata")
    parser.add_argument("--artist", default="", help="Optional song artist metadata")
    parser.add_argument("--version", default="", help="Optional difficulty name")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help="Output directory (default: _test_out)")
    parser.add_argument("--no-osz", action="store_true", help="Output raw .osu instead of packaged .osz")
    parser.add_argument("--proxy", default="http://127.0.0.1:7897", help="HTTP proxy for Hugging Face downloads (empty to disable)")
    args = parser.parse_args()

    audio_path = Path(args.audio).expanduser().resolve()
    if not audio_path.is_file():
        print(f"[ERROR] Audio file not found: {audio_path}", file=sys.stderr)
        sys.exit(2)

    out_dir = Path(args.out).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    print("=" * 72)
    print("  [AI DISCLAIMER / 严禁上传声明]")
    print("  本工具由开源 AI (Mapperatorinator) 生成谱面，仅限个人本地私下游玩，")
    print("  严禁上传至 osu! 官方谱面库或任何公开平台，严禁冒充人工谱面。")
    print("=" * 72)

    env = os.environ.copy()
    ff_dir = find_ffmpeg_dir()
    if ff_dir:
        env["PATH"] = ff_dir + os.pathsep + env.get("PATH", "")
    if args.proxy:
        env.setdefault("HTTP_PROXY", args.proxy)
        env.setdefault("HTTPS_PROXY", args.proxy)
    # Prevent hf-xet from stalling behind Windows local HTTP proxies
    env["HF_HUB_DISABLE_XET"] = "1"
    env["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"
    env["PYTHONUNBUFFERED"] = "1"

    mode_idx = {"standard": 0, "taiko": 1, "ctb": 2, "mania": 3}[args.mode]
    before = set(out_dir.glob("*"))

    cmd = [
        sys.executable,
        str(ENGINE_DIR / "inference.py"),
        f"--config-name={args.model}",
        f"audio_path={audio_path.as_posix()}",
        f"output_path={out_dir.as_posix()}",
        f"gamemode={mode_idx}",
        f"difficulty={args.difficulty}",
        f"year={args.year}",
        f"export_osz={'false' if args.no_osz else 'true'}",
        "use_server=false",
    ]
    if args.mapper_id > 0:
        cmd.append(f"mapper_id={args.mapper_id}")
    if mode_idx == 3:
        cmd.append(f"keycount={args.keycount}")
        if args.hold_note_ratio >= 0:
            cmd.append(f"hold_note_ratio={args.hold_note_ratio}")
    if mode_idx in (1, 3) and args.scroll_speed_ratio >= 0:
        cmd.append(f"scroll_speed_ratio={args.scroll_speed_ratio}")
    if args.od >= 0:
        cmd.append(f"overall_difficulty={args.od}")
    if args.hp >= 0:
        cmd.append(f"hp_drain_rate={args.hp}")
    if args.super_timing:
        cmd.append("super_timing=true")
        cmd.append(f"timer_bpm_threshold={args.timer_bpm_threshold}")
    if args.title:
        cmd.append(f"title='{args.title}'")
    if args.artist:
        cmd.append(f"artist='{args.artist}'")
    if args.version:
        cmd.append(f"version='{args.version}'")

    print("[RUN]", " ".join(cmd))
    res = subprocess.run(cmd, cwd=str(ENGINE_DIR), env=env)
    if res.returncode != 0:
        sys.exit(res.returncode)

    after = sorted(set(out_dir.glob("*")) - before, key=lambda p: p.stat().st_mtime, reverse=True)
    if not after:
        after = sorted(out_dir.glob("*.osz"), key=lambda p: p.stat().st_mtime, reverse=True)[:1]

    for f in after:
        if f.suffix.lower() in (".osu", ".osz"):
            stamp_output_artifact(f)
            print(f"[STAMPED AI-ONLY / DO-NOT-UPLOAD] {f}")


if __name__ == "__main__":
    main()
