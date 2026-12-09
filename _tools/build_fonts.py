# -*- coding: utf-8 -*-
"""
为 07-osu 生成轻量化自托管字体子集、fonts.css、多尺寸暖黑品牌图标并刷新 ?v= 缓存哈希。
仅抽取页面 .serif 标题与演示曲名所需字形给 QX Serif SemiBold（~40-50 KB），
以及拉丁/等宽数字给 MiSansNum（~6.5 KB），杜绝冗余体积与中文字体混排。

运行：
    python -X utf8 D:\QX_t1me_plan\07-osu\_tools\build_fonts.py
"""
import hashlib
import math
import os
import re
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter, load_font, save_font

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
FONTS_DIR = SRC / "fonts"
FONTS_CSS = SRC / "css" / "fonts.css"

SERIF_CACHE = Path(os.environ.get(
    "QX_SERIF_CACHE",
    r"C:\Users\qixiang\Desktop\个人摄影网站\_tools\_fonts_cache",
))
UNIVERSE_FONTS = Path(os.environ.get(
    "UNIVERSE_FONTS",
    ROOT.parent / "02-universe" / "src" / "fonts",
))


def collect_serif_chars() -> set[int]:
    chars: set[int] = set(range(0x20, 0x7F))
    extra = "·×–—…★←→↑↓「」『』《》【】（）—：；，。！？、"
    chars.update(ord(c) for c in extra)

    # 精准扫描 index.html / 404.html 中所有带 .serif 类的标签文字与 data-zh/data-en
    for html_name in ["index.html", "404.html"]:
        hp = SRC / html_name
        if not hp.exists():
            continue
        txt = hp.read_text(encoding="utf-8")
        # 匹配 class="...serif..." 所在标签及其内部文本
        for m in re.finditer(r'<([a-z0-9]+)\b[^>]*class="[^"]*\bserif\b[^"]*"[^>]*>(.*?)</\1>', txt, re.S | re.I):
            tag_full = m.group(0)
            for attr in re.findall(r'data-(?:zh|en)="([^"]+)"', tag_full):
                chars.update(ord(c) for c in attr if ord(c) >= 0x20)
            inner = re.sub(r'<[^>]+>', '', m.group(2))
            chars.update(ord(c) for c in inner if ord(c) >= 0x20)

    # 加上 Demo 曲名中文字形与 404 页标题字形
    demo_titles = "Nocturne Pulse · 内置声学演示 等待载入谱面 轨道外没有这个页面"
    chars.update(ord(c) for c in demo_titles if ord(c) >= 0x20)
    return chars


def format_unicode_range(codepoints: list[int]) -> str:
    cps = sorted(set(codepoints))
    if not cps:
        return ""
    ranges = []
    start = prev = cps[0]
    for cp in cps[1:]:
        if cp == prev + 1:
            prev = cp
        else:
            ranges.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
            start = prev = cp
    ranges.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
    return ",".join(ranges)


def subset_font(src_path: Path, dst_path: Path, unicodes: set[int]) -> list[int]:
    opts = Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    font = load_font(str(src_path), opts)
    subsetter = Subsetter(options=opts)
    subsetter.populate(unicodes=unicodes)
    subsetter.subset(font)
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    save_font(font, str(dst_path), opts)
    cmap = font.getBestCmap() or {}
    font.close()
    return sorted(cmap.keys())


def build_brand_icons() -> None:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        print("[!] Pillow 未安装，跳过 PNG/ICO 图标重绘")
        return

    def render_icon(size: int) -> Image.Image:
        s = size * 4
        img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        r_box = int(round(s * 14 / 64))
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=r_box, fill=(15, 15, 15, 255))

        cx = cy = s / 2
        r_out = s * 23 / 64
        w_out = max(2, int(round(s * 1.6 / 64)))
        for seg in range(16):
            a0 = seg * (360 / 16)
            a1 = a0 + (360 / 32)
            bbox = [cx - r_out, cy - r_out, cx + r_out, cy + r_out]
            d.arc(bbox, start=a0, end=a1, fill=(242, 241, 237, 72), width=w_out)

        r_mid = s * 15.5 / 64
        w_mid = max(2, int(round(s * 3.2 / 64)))
        d.ellipse([cx - r_mid, cy - r_mid, cx + r_mid, cy + r_mid], outline=(242, 241, 237, 255), width=w_mid)

        r_dot = s * 3.4 / 64
        d.ellipse([cx - r_dot, cy - r_dot, cx + r_dot, cy + r_dot], fill=(232, 114, 158, 255))

        return img.resize((size, size), Image.Resampling.LANCZOS)

    for sz, name in [(180, "icon-180.png"), (192, "icon-192.png"), (512, "icon-512.png")]:
        render_icon(sz).save(SRC / name, format="PNG", optimize=True)
        print(f"[ok] {name} ({(SRC / name).stat().st_size / 1024:.1f} KB)")

    ico_base = render_icon(256)
    ico_base.save(SRC / "favicon.ico", format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    print(f"[ok] favicon.ico ({(SRC / 'favicon.ico').stat().st_size / 1024:.1f} KB)")


def sha10(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:10]


def stamp_html_versions() -> None:
    asset_map = {
        "css/fonts.css": sha10(SRC / "css" / "fonts.css"),
        "css/style.css": sha10(SRC / "css" / "style.css"),
        "js/init.js": sha10(SRC / "js" / "init.js"),
        "js/zip.js": sha10(SRC / "js" / "zip.js"),
        "js/osu.js": sha10(SRC / "js" / "osu.js"),
        "js/hitsound.js": sha10(SRC / "js" / "hitsound.js"),
        "js/demo.js": sha10(SRC / "js" / "demo.js"),
        "js/player.js": sha10(SRC / "js" / "player.js"),
        "js/app.js": sha10(SRC / "js" / "app.js"),
    }
    for html_name in ["index.html", "404.html"]:
        hp = SRC / html_name
        txt = hp.read_text(encoding="utf-8")
        for rel, h in asset_map.items():
            txt = re.sub(
                rf'((?:href|src)="){re.escape(rel)}(?:\?v=[0-9a-f]+)?(")',
                rf'\g<1>{rel}?v={h}\g<2>',
                txt,
            )
        hp.write_bytes(txt.replace("\r\n", "\n").encode("utf-8"))
        print(f"[ok] stamped ?v= hashes in {html_name}")


def main() -> int:
    # Remove unused light subset if present
    old_light = FONTS_DIR / "qx-serif-light-osu.woff2"
    if old_light.exists():
        old_light.unlink()

    serif_chars = collect_serif_chars()
    print(f"[info] collected {len(serif_chars)} serif display codepoints")

    serif_sb_src = SERIF_CACHE / "NotoSerifSC-SemiBold.otf"
    if not serif_sb_src.exists():
        print(f"[x] missing QX Serif SemiBold source in {SERIF_CACHE}")
        return 1

    sb_cps = subset_font(serif_sb_src, FONTS_DIR / "qx-serif-semibold-osu.woff2", serif_chars)
    print(
        f"[ok] QX Serif SemiBold: {len(sb_cps)} glyphs, "
        f"{(FONTS_DIR / 'qx-serif-semibold-osu.woff2').stat().st_size / 1024:.1f} KB"
    )

    latin_chars = set(range(0x20, 0x7F)) | {ord(c) for c in "·×–—…←→°"}
    mi_reg_src = UNIVERSE_FONTS / "misans-regular-uv.woff2"
    mi_med_src = UNIVERSE_FONTS / "misans-medium-uv.woff2"
    mi_blocks = []
    if mi_reg_src.exists() and mi_med_src.exists():
        r_cps = subset_font(mi_reg_src, FONTS_DIR / "misans-num-regular.woff2", latin_chars)
        m_cps = subset_font(mi_med_src, FONTS_DIR / "misans-num-medium.woff2", latin_chars)
        print(
            f"[ok] MiSansNum Regular: {len(r_cps)} glyphs, "
            f"{(FONTS_DIR / 'misans-num-regular.woff2').stat().st_size / 1024:.1f} KB"
        )
        print(
            f"[ok] MiSansNum Medium:  {len(m_cps)} glyphs, "
            f"{(FONTS_DIR / 'misans-num-medium.woff2').stat().st_size / 1024:.1f} KB"
        )
        r_range = format_unicode_range(r_cps)
        m_range = format_unicode_range(m_cps)
        mi_blocks.append(
            f'@font-face{{\n'
            f'  font-family:"MiSansNum";\n'
            f'  font-style:normal;font-weight:400;font-display:swap;\n'
            f'  src:url("../fonts/misans-num-regular.woff2") format("woff2");\n'
            f'  unicode-range:{r_range};\n'
            f'}}\n'
            f'@font-face{{\n'
            f'  font-family:"MiSansNum";\n'
            f'  font-style:normal;font-weight:500 700;font-display:swap;\n'
            f'  src:url("../fonts/misans-num-medium.woff2") format("woff2");\n'
            f'  unicode-range:{m_range};\n'
            f'}}\n'
        )

    sb_range = format_unicode_range(sb_cps)
    css_text = (
        "/* =========================================================\n"
        "   osu.qxtime.dev · 自托管字体子集（由 _tools/build_fonts.py 自动生成）\n"
        "   QX Serif 覆盖本站全部 .serif 标题；MiSansNum 覆盖拉丁与等宽数字。\n"
        "   ========================================================= */\n"
        '@font-face{\n'
        '  font-family:"QX Serif";\n'
        '  font-style:normal;font-weight:400 700;font-display:swap;\n'
        '  src:url("../fonts/qx-serif-semibold-osu.woff2") format("woff2");\n'
        f'  unicode-range:{sb_range};\n'
        '}\n'
        + "".join(mi_blocks)
    )
    FONTS_CSS.write_bytes(css_text.replace("\r\n", "\n").encode("utf-8"))
    print(f"[ok] wrote {FONTS_CSS} ({FONTS_CSS.stat().st_size / 1024:.1f} KB)")

    build_brand_icons()
    stamp_html_versions()
    return 0


if __name__ == "__main__":
    sys.exit(main())
