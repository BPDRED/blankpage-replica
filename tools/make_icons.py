"""Draws the app icon (a black page with three lines) as PNGs, with no image libraries.
Run: python3 tools/make_icons.py   (writes web and Android icons)."""
import struct, zlib, os

def draw(size, bg=(249, 249, 249), pad=0.0, round_bg=False, transparent=False):
    w = h = size
    s = size * (1 - 2 * pad)
    o = size * pad
    r = s * 0.14
    x0, y0, x1, y1 = o + s * 0.18, o + s * 0.1, o + s * 0.82, o + s * 0.9
    rows = []
    for y in range(h):
        row = bytearray([0])
        for x in range(w):
            inside = x0 <= x <= x1 and y0 <= y <= y1
            if inside:
                cx = x0 + r if x < x0 + r else (x1 - r if x > x1 - r else x)
                cy = y0 + r if y < y0 + r else (y1 - r if y > y1 - r else y)
                inside = (x - cx) ** 2 + (y - cy) ** 2 <= r * r
            line = any(o + s * ly <= y <= o + s * ly + s * 0.045 and o + s * 0.3 <= x <= o + s * (0.3 + lw) for ly, lw in [(0.32, 0.46), (0.45, 0.36), (0.58, 0.40)])
            in_circle = (x - w / 2) ** 2 + (y - h / 2) ** 2 <= (w / 2) ** 2
            if inside and line:
                c = (249, 249, 249, 255)
            elif inside:
                c = (17, 17, 17, 255)
            elif transparent or (round_bg and not in_circle):
                c = (0, 0, 0, 0)
            else:
                c = bg + (255,)
            row += bytes(c)
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')

def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, 'wb').write(data)

root = os.path.join(os.path.dirname(__file__), '..')
web = os.path.join(root, 'apps/web/public')
save(f'{web}/icon-192.png', draw(192))
save(f'{web}/icon-512.png', draw(512))
save(f'{web}/icon-1024.png', draw(1024))

res = os.path.join(root, 'apps/android/android/app/src/main/res')
if os.path.isdir(res):
    for name, px in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
        save(f'{res}/mipmap-{name}/ic_launcher.png', draw(px))
        save(f'{res}/mipmap-{name}/ic_launcher_round.png', draw(px, round_bg=True))
        fg = int(px * 108 / 48)
        save(f'{res}/mipmap-{name}/ic_launcher_foreground.png', draw(fg, pad=0.2, transparent=True))
    print('android icons written')
print('web icons written')
