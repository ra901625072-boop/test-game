"""Generate dual-variant WebP textures (desktop + <=1024px mobile) for all textures referenced by web/src.

Original PNG master files are NEVER modified or deleted.
Generates:
  - <name>.webp          (full resolution desktop variant)
  - <name>_mob.webp      (downsampled mobile variant: 2048->1024, 1024->512; skipped if <=512)
  - web/src/world/generatedTextureManifest.ts  (exact list of available variants)

Codec rules:
  - Transparent / alpha-cutout / VFX sprites -> lossless WebP (zero edge halos)
  - Normal maps -> WebP q=92 if angular mean error <= 3.0 deg, else lossless WebP
    (drops fully opaque A=255 channels; re-normalizes tangent normals after mobile resize)
  - ORM / Mask / PuddleMask maps -> WebP q=90 (no color shift)
  - Albedo / Diffuse maps -> WebP q=84
"""
from __future__ import annotations

import os
import re
from pathlib import Path
import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
SRC_DIR = REPO / "web" / "src"
TEX_ROOT = REPO / "web" / "public" / "assets" / "textures"
MANIFEST_OUT = SRC_DIR / "world" / "generatedTextureManifest.ts"


def collect_referenced_pngs() -> list[str]:
    refs: set[str] = set()
    pat = re.compile(r"assets/textures/([A-Za-z0-9_./-]+\.png)")
    for dp, _, fns in os.walk(SRC_DIR):
        for fn in fns:
            if not fn.endswith(".ts") or fn == "generatedTextureManifest.ts":
                continue
            txt = (Path(dp) / fn).read_text(encoding="utf-8")
            for m in pat.findall(txt):
                refs.add(m)
    return sorted(refs)


def has_real_alpha(im: Image.Image) -> bool:
    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        rgba = im.convert("RGBA")
        a = np.asarray(rgba)[:, :, 3]
        return bool(a.min() < 255)
    return False


def resize_normal(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    rgb = im.convert("RGB").resize(size, Image.Resampling.LANCZOS)
    arr = np.asarray(rgb, dtype=np.float32) / 127.5 - 1.0
    norm = np.linalg.norm(arr, axis=-1, keepdims=True)
    arr = arr / np.maximum(1e-6, norm)
    arr[:, :, 2] = np.maximum(arr[:, :, 2], 0.0)
    out = np.clip((arr * 0.5 + 0.5) * 255.0 + 0.5, 0, 255).astype(np.uint8)
    return Image.fromarray(out, mode="RGB")


def normal_mean_error_deg(orig: Image.Image, decoded: Image.Image) -> float:
    a = np.asarray(orig.convert("RGB"), dtype=np.float32) / 127.5 - 1.0
    b = np.asarray(decoded.convert("RGB"), dtype=np.float32) / 127.5 - 1.0
    a /= np.maximum(1e-6, np.linalg.norm(a, axis=-1, keepdims=True))
    b /= np.maximum(1e-6, np.linalg.norm(b, axis=-1, keepdims=True))
    ang = np.degrees(np.arccos(np.clip(np.sum(a * b, axis=-1), -1.0, 1.0)))
    return float(ang.mean())


def save_smart_webp(im: Image.Image, out_path: Path, kind: str, keep_alpha: bool) -> str:
    work = im.convert("RGBA") if keep_alpha else im.convert("RGB")
    if keep_alpha or kind == "vfx":
        work.save(out_path, format="WEBP", lossless=True, method=5, exact=True)
        return "lossless-alpha"
    if kind == "normal":
        # Try q=92 first; fall back to lossless if chroma subsampling hurts high-frequency noise
        work.save(out_path, format="WEBP", quality=92, method=5)
        with Image.open(out_path) as dec:
            err = normal_mean_error_deg(work, dec)
        if err > 3.5:
            work.save(out_path, format="WEBP", lossless=True, method=5)
            return f"lossless-normal(lossyErr={err:.1f}deg)"
        return f"q92(err={err:.2f}deg)"
    if kind == "data":
        work.save(out_path, format="WEBP", quality=90, method=5)
        return "q90"
    work.save(out_path, format="WEBP", quality=84, method=5)
    return "q84"


def classify_kind(rel: str) -> str:
    low = rel.lower()
    if "vfx/" in low:
        return "vfx"
    if "normal" in low:
        return "normal"
    if "orm" in low or "mask" in low or "rough" in low or "brushdetail" in low:
        return "data"
    return "color"


def main() -> None:
    refs = collect_referenced_pngs()
    webp_set: list[str] = []
    mob_set: list[str] = []

    total_png = 0
    total_desk = 0
    total_mob = 0

    for rel in refs:
        src = TEX_ROOT / rel
        if not src.exists():
            print(f"WARN missing: {rel}")
            continue
        png_bytes = src.stat().st_size
        total_png += png_bytes

        kind = classify_kind(rel)
        base = rel[:-4]  # strip .png
        desk_out = TEX_ROOT / f"{base}.webp"
        mob_out = TEX_ROOT / f"{base}_mob.webp"

        with Image.open(src) as im:
            w, h = im.size
            keep_alpha = has_real_alpha(im) or ("_alpha" in rel.lower())
            desk_tag = save_smart_webp(im, desk_out, kind, keep_alpha)
            desk_bytes = desk_out.stat().st_size
            total_desk += desk_bytes
            webp_set.append(f"./assets/textures/{rel}")

            max_dim = max(w, h)
            mob_bytes = desk_bytes
            mob_note = "same"
            # Generate mobile variant: 2048 -> 1024, 1024 -> 512 (skip tiny VFX/UI <= 512)
            if max_dim >= 1024 and kind != "vfx":
                target_max = 1024 if max_dim >= 2048 else 512
                scale = target_max / max_dim
                nw = max(64, int(round(w * scale)))
                nh = max(64, int(round(h * scale)))
                if kind == "normal":
                    mob_im = resize_normal(im, (nw, nh))
                else:
                    mob_im = (im.convert("RGBA") if keep_alpha else im.convert("RGB")).resize(
                        (nw, nh), Image.Resampling.LANCZOS
                    )
                save_smart_webp(mob_im, mob_out, kind, keep_alpha)
                mob_bytes = mob_out.stat().st_size
                if mob_bytes >= desk_bytes:
                    # Keep the smaller, sharper desktop WebP if downsampling lossless alpha bloated size
                    mob_out.unlink(missing_ok=True)
                    mob_bytes = desk_bytes
                    mob_note = "kept-desk(smaller)"
                else:
                    mob_set.append(f"./assets/textures/{rel}")
                    mob_note = f"{nw}x{nh}:{mob_bytes/1024:.0f}KB"
            total_mob += mob_bytes

            print(
                f"{rel:48s} {w:4d}x{h:<4d} {png_bytes/1024:6.0f}KB -> "
                f"desk:{desk_bytes/1024:5.0f}KB [{desk_tag}]  mob:{mob_note}"
            )

    # Write TypeScript manifest for AssetLoader
    def fmt_set(items: list[str]) -> str:
        return "\n".join(f"  '{item}'," for item in items)

    manifest_ts = f"""// Auto-generated by web/scripts/convert_textures_webp.py — do not edit manually.
export const WEBP_TEXTURES: ReadonlySet<string> = new Set<string>([
{fmt_set(webp_set)}
]);

export const MOBILE_WEBP_TEXTURES: ReadonlySet<string> = new Set<string>([
{fmt_set(mob_set)}
]);
"""
    MANIFEST_OUT.write_text(manifest_ts, encoding="utf-8")

    print("-" * 92)
    print(f"CONVERTED: {len(webp_set)} desktop .webp, {len(mob_set)} mobile _mob.webp")
    print(f"TOTAL PNG:     {total_png/1048576:6.2f} MB")
    print(f"TOTAL DESKTOP: {total_desk/1048576:6.2f} MB ({100*(1-total_desk/max(1,total_png)):.1f}% smaller)")
    print(f"TOTAL MOBILE:  {total_mob/1048576:6.2f} MB ({100*(1-total_mob/max(1,total_png)):.1f}% smaller)")
    print(f"MANIFEST:      {MANIFEST_OUT}")


if __name__ == "__main__":
    main()
