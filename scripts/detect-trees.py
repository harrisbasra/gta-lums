"""Finds tree crowns on campus from aerial imagery and writes data/trees.json.

    pip install pillow numpy
    python3 scripts/detect-trees.py            # or: npm run data:trees

OSM has almost no trees mapped at LUMS, but the campus is full of them. This script downloads
Esri World Imagery tiles (zoom 18, about 0.5 m per pixel) into data/raw/tiles (git-ignored, never
committed), finds dark, textured green pixels (canopy, as opposed to smooth lighter lawns), removes
buildings, pitches, parking and water using the OSM snapshot, and keeps local maxima at least 5 m
apart. Output: [[lat, lon, crownRadiusMetres], ...] rounded to ~10 cm. Only these derived points are
committed; the imagery itself is not redistributed. Run it again if the canopy looks wrong, and
check the overlay it writes to data/raw/trees-overlay.jpg.
"""
import json
import math
import os
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Z = 18
S, W, N, E = 31.4655, 74.4040, 31.4745, 74.4165
CAMPUS_WAY_ID = 70017485
MIN_SPACING_M = 5.0
TILE_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"

n = 2 ** Z


def tile_xy(lat, lon):
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


tx0, ty0 = (int(v) for v in tile_xy(N, W))
tx1, ty1 = (int(v) for v in tile_xy(S, E))
os.makedirs(os.path.join(ROOT, "data/raw/tiles"), exist_ok=True)
img = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
for x in range(tx0, tx1 + 1):
    for y in range(ty0, ty1 + 1):
        f = os.path.join(ROOT, f"data/raw/tiles/{Z}_{x}_{y}.jpg")
        if not os.path.exists(f):
            req = urllib.request.Request(TILE_URL.format(z=Z, x=x, y=y), headers={"User-Agent": "gta-lums-trees"})
            with urllib.request.urlopen(req, timeout=30) as r, open(f, "wb") as out:
                out.write(r.read())
        img.paste(Image.open(f), ((x - tx0) * 256, (y - ty0) * 256))


def px(lat, lon):
    x, y = tile_xy(lat, lon)
    return (x - tx0) * 256, (y - ty0) * 256


def latlon(x, y):
    X, Y = x / 256 + tx0, y / 256 + ty0
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * Y / n)))), X / n * 360 - 180


osm = json.load(open(os.path.join(ROOT, "data/osm/lums-area.osm.json")))["elements"]
campus = next((e for e in osm if e["type"] == "way" and e["id"] == CAMPUS_WAY_ID), None)
if not campus:
    sys.exit("campus outline missing from the OSM snapshot")

inside = Image.new("L", img.size, 0)
ImageDraw.Draw(inside).polygon([px(p["lat"], p["lon"]) for p in campus["geometry"]], fill=255)
excluded = Image.new("L", img.size, 0)
draw = ImageDraw.Draw(excluded)
for e in osm:
    t = e.get("tags", {})
    g = e.get("geometry")
    if e["type"] != "way" or not g or len(g) < 3:
        continue
    if ("building" in t or t.get("leisure") == "pitch" or t.get("amenity") == "parking"
            or t.get("power") == "generator" or t.get("natural") == "water"):
        draw.polygon([px(p["lat"], p["lon"]) for p in g], fill=255)
excluded = excluded.filter(ImageFilter.MaxFilter(3))

A = np.asarray(img).astype(float)
R, G, B = A[..., 0], A[..., 1], A[..., 2]
bright = (R + G + B) / 3
excess_green = 2 * G - R - B
gray = Image.fromarray(bright.astype(np.uint8))
mean = np.asarray(gray.filter(ImageFilter.BoxBlur(3))).astype(float)
mean_sq = np.asarray(Image.fromarray(np.clip(bright * bright / 255, 0, 255).astype(np.uint8))
                     .filter(ImageFilter.BoxBlur(3))).astype(float) * 255
texture = np.sqrt(np.clip(mean_sq - mean * mean, 0, None))
canopy = (excess_green > 6) & (bright < 115) & ((bright < 80) | (texture > 9))
canopy &= (np.asarray(inside) > 0) & (np.asarray(excluded) == 0)
canopy_img = Image.fromarray((canopy * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5))
score = np.asarray(canopy_img.filter(ImageFilter.GaussianBlur(3))).astype(float)

m_per_px = 156543.03 * math.cos(math.radians((S + N) / 2)) / n
spacing_px = int(round(MIN_SPACING_M / m_per_px))
peaks = np.asarray(Image.fromarray(score.astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * (spacing_px // 2) + 1))).astype(float)
ys, xs = np.where((score >= peaks) & (score > 110))
taken = np.zeros(score.shape, bool)
trees = []
for i in np.argsort(-score[ys, xs]):
    x, y = xs[i], ys[i]
    if taken[y, x]:
        continue
    r = 3
    while r < 16 and score[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1].mean() > 90:
        r += 1
    taken[max(0, y - spacing_px):y + spacing_px + 1, max(0, x - spacing_px):x + spacing_px + 1] = True
    lat, lon = latlon(x, y)
    trees.append([round(lat, 6), round(lon, 6), round(min(r * m_per_px, 7.5), 1)])

trees.sort()
with open(os.path.join(ROOT, "data/trees.json"), "w") as f:
    f.write("[\n" + ",\n".join(json.dumps(t) for t in trees) + "\n]\n")

overlay = img.copy()
d = ImageDraw.Draw(overlay)
for lat, lon, r in trees:
    x, y = px(lat, lon)
    rp = r / m_per_px
    d.ellipse([x - rp, y - rp, x + rp, y + rp], outline=(255, 40, 40))
overlay.save(os.path.join(ROOT, "data/raw/trees-overlay.jpg"), quality=85)
print(f"{len(trees)} trees -> data/trees.json (overlay: data/raw/trees-overlay.jpg)")
