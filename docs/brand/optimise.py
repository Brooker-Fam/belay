# Make the Home Screen PNGs small: an adaptive palette (the icon is a handful of flat colours plus
# their anti-aliased edges), no dithering, optimised. Reports sizes and the worst pixel error.
# python3 -I optimise.py <in.png> <out.png> <colours>
import sys
from PIL import Image, ImageChops

src, dst, colours = sys.argv[1], sys.argv[2], int(sys.argv[3])
im = Image.open(src).convert("RGB")
q = im.quantize(colors=colours, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
q.save(dst, optimize=True)
back = Image.open(dst).convert("RGB")
diff = ImageChops.difference(im, back)
worst = max(max(band) for band in (diff.getextrema()))
mean = sum(sum(px) for px in diff.get_flattened_data()) / (im.width * im.height * 3)
import os
print(f"{dst}: {os.path.getsize(src)} -> {os.path.getsize(dst)} bytes, worst {worst}, mean {mean:.2f}")
