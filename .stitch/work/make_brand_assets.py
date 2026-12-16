"""重新生成 logo.png / favicon.png（2026-12-16 主理人第 1 条整改：不要拉伸、要填充、要看整个图标）。

上一版的问题：
- logo.png = 附图1 裁了个「头」（crop 138,27,263,152）⇒ 页面上看不到整个图标；
- favicon.png = 附图2 裁了个「头肩」（crop 70,25,255,210）⇒ 同样是残缺的人物；
- 侧栏 img 用 object-cover ⇒ 任何非正方形图都会被裁掉边缘。

这一版的做法（两个图同一条流水线）：
1. 读原图，去掉四周空白（按与纯白底的差异求墨迹包围盒，**只裁空白，不裁图形**）；
2. **等比**缩放进正方形画布（长边贴边 + 四周留 6% 余量）⇒ 不拉伸、不裁切、主体占满；
3. 缩放完再 `MinFilter(3)` 加粗线条（线稿缩到 36px / 16px 会糊，必须在缩小之后加粗）；
4. 输出正方形 PNG：logo 160×160（侧栏 36px）、favicon 256×256（tab 16~32px）。

用法：backend/.venv/Scripts/python.exe .stitch/work/make_brand_assets.py

2026-12-16 主理人「把左上角 logo 和 tab 上的 icon 换一下」⇒ 下面两个源对调：
- logo.png    ← favicon_ref.png（附图2 半身像，竖幅；侧栏 36px 里是半身剪影）
- favicon.png ← logo_ref.png  （附图1 头像，正方形；tab 16px 里一眼能认）
想再换回来：把这两行左右互换即可。
"""
import os

from PIL import Image, ImageChops, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SRC = os.path.join(HERE, "assets")
OUT = os.path.join(ROOT, "frontend", "public")

PAD = 0.06  # 四周留白比例（相对正方形边长）

# 哪个源给 logo、哪个源给 tab（对调就改这两行）
LOGO_SRC = "favicon_ref.png"  # 附图2：半身像
FAVICON_SRC = "logo_ref.png"  # 附图1：头像


def ink_bbox(im: Image.Image):
    """墨迹包围盒：与纯白底差异 > 18 的像素算作「有内容」。"""
    rgb = im.convert("RGB")
    bg = Image.new("RGB", rgb.size, (255, 255, 255))
    diff = ImageChops.difference(rgb, bg).convert("L").point(lambda v: 255 if v > 18 else 0)
    return diff.getbbox()


def build(src_name: str, out_name: str, size: int):
    im = Image.open(os.path.join(SRC, src_name)).convert("RGB")
    bb = ink_bbox(im)
    if bb:
        im = im.crop(bb)  # 只裁空白边，不裁图形
    inner = int(size * (1 - PAD * 2))
    scale = inner / max(im.size)
    nw = max(1, round(im.width * scale))
    nh = max(1, round(im.height * scale))
    im = im.resize((nw, nh), Image.LANCZOS)  # 等比，绝不拉伸
    canvas = Image.new("RGB", (size, size), (255, 255, 255))
    canvas.paste(im, ((size - nw) // 2, (size - nh) // 2))
    canvas = canvas.filter(ImageFilter.MinFilter(3))  # 缩小之后再加粗线条
    path = os.path.join(OUT, out_name)
    canvas.save(path)
    print("%-12s <- %-16s 源墨迹%s → 输出%s（主体 %dx%d，占画布 %.0f%%）"
          % (out_name, src_name, bb, (size, size), nw, nh, 100 * nw / size))


build(LOGO_SRC, "logo.png", 160)
build(FAVICON_SRC, "favicon.png", 256)
print("done")
