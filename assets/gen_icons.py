"""生成 TabHub 扩展图标 — 圆角方块 + 白色六边形（对应 ⬡ logo）"""
from PIL import Image, ImageDraw
import math, os

def create_icon(size, path):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # 圆角方块背景 (#6366f1)
    margin = max(1, size // 8)
    radius = max(2, size // 4)
    draw.rounded_rectangle(
        [margin, margin, size - margin, size - margin],
        radius=radius, fill=(99, 102, 241, 255)
    )

    # 六边形顶点（尖顶朝上）
    cx, cy = size / 2, size / 2
    r = size * 0.28
    pts = []
    for i in range(6):
        a = math.pi / 3 * i - math.pi / 2
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))

    # 六边形描边
    lw = max(1, int(size * 0.07))
    for i in range(6):
        draw.line([pts[i], pts[(i + 1) % 6]], fill=(255, 255, 255, 255), width=lw)

    # 中心圆点
    dr = max(1, int(size * 0.05))
    draw.ellipse([cx - dr, cy - dr, cx + dr, cy + dr], fill=(255, 255, 255, 255))

    img.save(path)
    print(f"OK {path} ({size}x{size})")

base = r"D:\code\vibecode\workbuddy\tab\assets"
os.makedirs(base, exist_ok=True)
for s in (16, 48, 128):
    create_icon(s, os.path.join(base, f"icon-{s}.png"))
