"""Builds the sticker library of GQ Chat into public/stickers and src/lib/stickerList.js. Only sources free for commercial use:
  gif/  Google's animated Noto emoji (Lottie), CC BY 4.0, unmodified, gzip: npm package optio-emoji-animated
  3d/   Microsoft Fluent Emoji 3D, MIT: npm package @lobehub/fluent-emoji-3d
  gq/   drawn here, ours
usage: python3 scripts/gen_stickers.py <unpacked optio-emoji-animated> <unpacked fluent-emoji-3d>"""
import json, os, re, shutil, sys, unicodedata
noto, fluent = sys.argv[1], sys.argv[2]
out = "public/stickers"
shutil.rmtree(out, ignore_errors=True)
for d in ("gif", "3d", "gq"): os.makedirs(f"{out}/{d}")
SKIP = {"1f595", "a9_fe0f", "ae_fe0f", "2122_fe0f"}
def name(cp):
    try: n = unicodedata.name(chr(int(cp.split("_")[0], 16)))
    except ValueError: return None
    return n.lower().replace(" sign", "").replace(" symbol", "")
def order(cp):  # faces, then hands and hearts, then the rest
    v = int(cp.split("_")[0], 16)
    face = 0x1f600 <= v <= 0x1f644 or 0x1f910 <= v <= 0x1f917 or 0x1f920 <= v <= 0x1f92f or 0x1f970 <= v <= 0x1f97a or 0x1fae0 <= v <= 0x1faea
    hand = 0x1f446 <= v <= 0x1f450 or 0x1f918 <= v <= 0x1f91f or 0x1faf0 <= v <= 0x1faf8 or v in (0x1f64c, 0x1f64f, 0x1f4aa, 0x270a, 0x270b, 0x270c)
    fun = v in (0x1f389, 0x1f38a, 0x1f525, 0x1f4af, 0x1f680, 0x1f4c8, 0x1f4c9, 0x1f4ca, 0x1f4b8, 0x1fa99, 0x1f3c6, 0x2764, 0x1f402, 0x1f43b, 0x26a1, 0x2b50, 0x1f911)
    return (0 if fun else 1 if face else 2 if hand else 3, v)
gifs = sorted((f[:-8] for f in os.listdir(f"{noto}/lottie") if f.endswith(".json.gz") and not re.search("1f3f[b-f]", f)), key=order)
gif = []
for cp in gifs:
    if cp in SKIP or not name(cp): continue
    shutil.copy(f"{noto}/lottie/{cp}.json.gz", f"{out}/gif/{cp}.bin"); gif.append([cp, name(cp)])
extra = "1f4bc 1f4b0 1f4b5 1f3e6 1f4c6 1f4dd 1f4b9 1f3c5 1f4e2 1f6e1 1f511 1f9ee 1f4f1 1f5a5 1f3ed 1f3d7 1f6e2 1f33e 2615 1f37d 1f6cc 1f3d6 1f384".split()
have = {f[:-5]: f for f in os.listdir(f"{fluent}/assets")}
three = []
for cp in extra + [c for c in gifs if c not in extra]:
    if cp in SKIP or not name(cp) or order(cp)[0] == 3 and cp not in extra and not (0x1f400 <= int(cp.split("_")[0], 16) <= 0x1f43f or 0x1f4a0 <= int(cp.split("_")[0], 16) <= 0x1f4ff): continue
    f = have.get(cp.replace("_", "-")) or have.get(cp + "-fe0f")
    if f: shutil.copy(f"{fluent}/assets/{f}", f"{out}/3d/{cp}.webp"); three.append([cp, name(cp)])

# ---- our own: an X-ray film with candles, a few words and one small movement
FONT = "font-family=\"'Arial Black','Archivo Black',Impact,Arial,sans-serif\" font-weight=\"900\" text-anchor=\"middle\""
def candle(x, top, h, col, extra=""): return f'<g><path d="M{x+7} {top-10}v{h+20}" stroke="{col}" stroke-width="2.4"/><rect x="{x}" y="{top}" width="14" height="{h}" rx="3" fill="{col}"/>{extra}</g>'
def move(attr, vals, dur): return f'<animate attributeName="{attr}" values="{vals}" dur="{dur}s" repeatCount="indefinite"/>'
def shift(vals, dur): return f'<animateTransform attributeName="transform" type="translate" values="{vals}" dur="{dur}s" repeatCount="indefinite"/>'
def turn(vals, dur): return f'<animateTransform attributeName="transform" type="rotate" values="{vals}" dur="{dur}s" repeatCount="indefinite"/>'
G, R, W, Y = "#22c55e", "#ef4444", "#ffffff", "#facc15"
def words(lines, col=W, size=25, y=None):
    y = y or 176 - (len(lines) - 1) * size
    return "".join(f'<text x="100" y="{y + i * size}" font-size="{size}" {FONT} fill="{col}" textLength="{min(172, int(len(l) * size * .74))}" lengthAdjust="spacingAndGlyphs">{l}</text>' for i, l in enumerate(lines))
def bars(cols, tops, hs): return "".join(candle(28 + i * 26, t, h, c) for i, (c, t, h) in enumerate(zip(cols, tops, hs)))
bell = f'<g>{turn("-14 100 26;14 100 26;-14 100 26", .7)}<path d="M100 26c-26 0-34 20-34 42v18l-10 14h88l-10-14V68c0-22-8-42-34-42z" fill="{W}"/><circle cx="100" cy="108" r="9" fill="{W}"/></g>'
S = {
 "market-open": ("market open bell", bell + words(["MARKET OPEN"], G, 22)),
 "market-closed": ("market closed bell night", f'<path d="M122 28a46 46 0 1 0 30 74 52 52 0 0 1-30-74z" fill="{W}"/><g fill="{W}">{shift("0 0;4 -8;0 0", 3)}<text x="146" y="52" font-size="22" {FONT}>z</text><text x="164" y="34" font-size="15" {FONT}>z</text></g>' + words(["MARKET", "CLOSED"], W, 25)),
 "all-time-high": ("all time high record", bars([G]*6, [84, 74, 68, 54, 46, 32], [26, 28, 22, 30, 26, 36]) + f'<path d="M16 16h136" stroke="{W}" stroke-width="2" stroke-dasharray="7 6">{move("stroke-dashoffset", "0;-26", 1)}</path>' + words(["ALL TIME", "HIGH"], G, 25)),
 "sea-of-green": ("sea of green up", f'<g>{shift("0 5;0 -5;0 5", 1.6)}' + bars([G]*6, [70, 52, 60, 40, 48, 30], [44, 52, 40, 60, 50, 66]) + "</g>" + words(["SEA OF", "GREEN"], G, 25)),
 "sea-of-red": ("sea of red down", f'<g>{shift("0 -5;0 5;0 -5", 1.6)}' + bars([R]*6, [28, 44, 36, 56, 48, 66], [66, 50, 60, 42, 52, 42]) + "</g>" + words(["SEA OF", "RED"], R, 25)),
 "sideways": ("sideways flat going nowhere", f'<g>{shift("-7 0;7 0;-7 0", 2)}' + bars([W, G, R, W, G, R], [62]*6, [22, 26, 24, 20, 25, 23]) + "</g>" + words(["GOING", "SIDEWAYS"], W, 25)),
 "results-day": ("results day quarterly", f'<rect x="58" y="24" width="84" height="92" rx="8" fill="none" stroke="{W}" stroke-width="4"/>' + "".join(f'<rect x="72" y="{42 + i * 17}" width="{w}" height="7" rx="3" fill="{W}">{move("width", f"0;{w};{w}", 2.4)}</rect>' for i, w in enumerate([56, 42, 50, 30])) + words(["RESULTS", "DAY"], Y, 25)),
 "circuit": ("circuit hit halted", f'<path d="M112 18 66 78h30l-10 44 50-64h-32z" fill="{Y}">{move("opacity", "1;.25;1;1", .9)}</path>' + words(["CIRCUIT", "HIT"], Y, 25)),
 "chai-break": ("chai tea break", f'<path d="M58 58h70v30a30 30 0 0 1-30 30H88a30 30 0 0 1-30-30z" fill="{W}"/><path d="M128 66h10a13 13 0 0 1 0 26h-11" fill="none" stroke="{W}" stroke-width="6"/>' + "".join(f'<path d="M{x} 48c-7-9 7-13 0-24" fill="none" stroke="{W}" stroke-width="4" stroke-linecap="round">{move("opacity", v, 1.8)}</path>' for x, v in ((78, ".2;1;.2"), (94, "1;.2;1"), (110, ".2;1;.2"))) + words(["CHAI BREAK"], W, 23)),
 "good-call": ("good call well done", f'<circle cx="100" cy="70" r="44" fill="none" stroke="{G}" stroke-width="6"/><path d="M78 70l16 17 30-34" fill="none" stroke="{G}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="70">{move("stroke-dashoffset", "70;0;0;0", 2)}</path>' + words(["GOOD CALL"], G, 24)),
 "checking": ("checking the numbers looking", f'<g>{shift("-16 0;16 0;-16 0", 2.2)}<circle cx="94" cy="62" r="30" fill="none" stroke="{W}" stroke-width="7"/><path d="M116 84l22 24" stroke="{W}" stroke-width="10" stroke-linecap="round"/></g>' + words(["CHECKING", "THE NUMBERS"], W, 22)),
 "weekend": ("weekend holiday happy", f'<g>{turn("0 100 72;360 100 72", 14)}' + "".join(f'<path d="M100 18v14" stroke="{Y}" stroke-width="7" stroke-linecap="round" transform="rotate({a} 100 72)"/>' for a in range(0, 360, 45)) + f'</g><circle cx="100" cy="72" r="28" fill="{Y}"/>' + words(["HAPPY", "WEEKEND"], Y, 25)),
}
gq = []
for k, (n, body) in S.items():
    open(f"{out}/gq/{k}.svg", "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path d="M18 2h142l38 36v144a16 16 0 0 1-16 16H18A16 16 0 0 1 2 182V18A16 16 0 0 1 18 2z" fill="#000" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>{body}</svg>')
    gq.append([k, n])
open(f"{out}/LICENCES.txt", "w").write("""Stickers and moving pictures in GQ Chat

gif/  Animated emoji by Google (Noto Emoji Animation, https://googlefonts.github.io/noto-emoji-animation/),
      licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Unmodified, stored compressed.
      Commercial use is allowed with this credit.

3d/   Fluent Emoji by Microsoft (https://github.com/microsoft/fluentui-emoji), MIT License.
      Copyright (c) Microsoft Corporation.
      Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
      documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
      rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
      permit persons to whom the Software is furnished to do so, subject to the following conditions:
      The above copyright notice and this permission notice shall be included in all copies or substantial portions of
      the Software.
      THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
      THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
      AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
      TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
      SOFTWARE.
      Files prepared by the lobehub/fluent-emoji project, also MIT.

gq/   Drawn for GQuants.
""")
J = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
open("src/lib/stickerList.js", "w").write(f"// GENERATED by scripts/gen_stickers.py. [id, words to search by]\nexport const GIFS = {J(gif)};\nexport const STICKERS = {J(three)};\nexport const GQ_STICKERS = {J(gq)};\n")
print(len(gif), len(three), len(gq))
