"""홈 화면 아이콘 만들기 (iPhone '홈 화면에 추가', 갤럭시 '홈 화면에 추가', Mac 바탕화면 앱 아이콘).
   python3 scripts/make-icons.py  →  web/public/icons/*.png
   셀텍 공식 로고(server/assets/seltec-logo.png) + 아래 '견적' 띠."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO = os.path.join(ROOT, 'server', 'assets', 'seltec-logo.png')
FONT = os.path.join(ROOT, 'node_modules', 'pretendard', 'dist', 'public', 'static', 'Pretendard-Bold.otf')
OUT = os.path.join(ROOT, 'web', 'public', 'icons')
GREEN = (30, 59, 52)  # 화면 상단 막대와 같은 색 (#1e3b34)


def make(size, logo_w_ratio, band_ratio, text_ratio):
    S = 1024  # 크게 그린 뒤 줄여서 선명하게
    im = Image.new('RGB', (S, S), 'white')
    d = ImageDraw.Draw(im)
    band_top = int(S * (1 - band_ratio))
    d.rectangle([0, band_top, S, S], fill=GREEN)
    logo = Image.open(LOGO).convert('RGBA')
    lw = int(S * logo_w_ratio)
    lh = round(logo.height * lw / logo.width)
    logo = logo.resize((lw, lh), Image.LANCZOS)
    im.paste(logo, ((S - lw) // 2, (band_top - lh) // 2 + int(S * 0.02)), logo)
    font = ImageFont.truetype(FONT, int(S * text_ratio))
    text = '견적'
    bb = d.textbbox((0, 0), text, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.text(((S - tw) / 2 - bb[0], band_top + (S - band_top - th) / 2 - bb[1]), text, font=font, fill='white')
    return im.resize((size, size), Image.LANCZOS)


os.makedirs(OUT, exist_ok=True)
std = lambda n: make(n, 0.80, 0.36, 0.17)
std(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
std(192).save(os.path.join(OUT, 'icon-192.png'))
std(512).save(os.path.join(OUT, 'icon-512.png'))
# Mac 앱 아이콘: macOS 규격대로 투명 여백 + 둥근 사각형 (1024 중 824, 모서리 반경 약 185)
inner = make(824, 0.80, 0.36, 0.17).convert('RGBA')
mask = Image.new('L', (824, 824), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, 823, 823], radius=185, fill=255)
mac = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
mac.paste(inner, (100, 100), mask)
ImageDraw.Draw(mac).rounded_rectangle([100, 100, 923, 923], radius=185, outline=(214, 222, 218, 255), width=3)  # 밝은 배경에서도 테두리가 보이게
# 안드로이드 '가변 아이콘'(원·둥근 사각형으로 잘림)은 가운데 80% 안에 들어가도록 여백을 더 둔다
make(512, 0.62, 0.40, 0.14).save(os.path.join(OUT, 'icon-maskable-512.png'))
print('icons ->', OUT)
