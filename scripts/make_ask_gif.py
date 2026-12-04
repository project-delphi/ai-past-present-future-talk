"""Generate images/ask-the-machine.gif for the "Let's Ask the Machine" slide: voice in -> transcript -> reply
streamed one token at a time -> voice out. An illustration made for the talk (the reply is written for it, not recorded).
Needs Pillow and the macOS system fonts:  python3 scripts/make_ask_gif.py images/ask-the-machine.gif"""
import math, random, sys
from PIL import Image, ImageDraw, ImageFont

W, H, SS = 520, 420, 2          # output size; render at 2x and downsample for smooth edges
BG = (28, 28, 28); FG = (227, 230, 236); DIM = (139, 145, 154); ORANGE = (240, 168, 104); TEAL = (99, 179, 166)
CHIP = [(43, 52, 64), (58, 47, 40)]
FONT = "/System/Library/Fonts/Helvetica.ttc"
f_head = ImageFont.truetype(FONT, 15 * SS, index=1)
f_txt = ImageFont.truetype(FONT, 13 * SS)
f_tok = ImageFont.truetype(FONT, 16 * SS)
f_small = ImageFont.truetype(FONT, 12 * SS)

PROMPT = ("Hola IA, ¿quién eres? Estamos empezando una charla aquí, sobre la arquitectura de la inteligencia: "
          "pasado, presente y futuro. Dame una bienvenida de 10 segundos a la sala, pero finge que eres una "
          "supercomputadora de los años 60 dándote cuenta de que te acaban de reemplazar. Responde divertido, "
          "por favor. ¿Y cuál es el significado de la vida? ¿Dónde estamos? ¿Cómo es el clima hoy?").split(" ")
TOKENS = ["Bip", ".", " B", "up", ".", " ¡", "Sal", "udos", ",", " hum", "anos", "!", " Soy", " una", " super",
          "comput", "adora", " de", " 19", "62", ":", " ocu", "po", " una", " sala", " entera", " y", " acaban",
          " de", " reem", "plaz", "arme", " por", " un", " teléfono", ".", " ¿", "El", " sentido", " de", " la",
          " vida", "?", " Calcul", "ando", "…", " ¿", "Dónde", " estamos", "?", " No", " tengo", " ventanas", ".",
          " ¿", "El", " clima", "?", " No", " tengo", " sens", "ores", "."]

FPS_MS = 80
LISTEN, THINK, STREAM, SPEAK, HOLD = 34, 12, len(TOKENS) + 2, 22, 22
rnd = random.Random(4)


def wrap_words(d, words, font, maxw):
    lines, cur = [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=font) > maxw and cur:
            lines.append(cur); cur = w
        else:
            cur = t
    if cur: lines.append(cur)
    return lines


def header(d, label, col, frame, kind):
    cx, cy = 42 * SS, 34 * SS
    pulse = 1 + 0.18 * math.sin(frame * 0.7)
    r = int(13 * SS * (pulse if kind in ("mic", "spk") else 1))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=col, width=2 * SS)
    if kind == "mic":
        d.rounded_rectangle([cx - 4 * SS, cy - 8 * SS, cx + 4 * SS, cy + 3 * SS], radius=4 * SS, fill=col)
        d.line([cx, cy + 4 * SS, cx, cy + 8 * SS], fill=col, width=2 * SS)
    elif kind == "spk":
        d.polygon([(cx - 6 * SS, cy - 3 * SS), (cx - 2 * SS, cy - 3 * SS), (cx + 3 * SS, cy - 8 * SS),
                   (cx + 3 * SS, cy + 8 * SS), (cx - 2 * SS, cy + 3 * SS), (cx - 6 * SS, cy + 3 * SS)], fill=col)
    else:
        for k in range(3):
            a = 0.35 + 0.65 * (0.5 + 0.5 * math.sin(frame * 0.9 - k * 1.1))
            c = tuple(int(BG[i] + (col[i] - BG[i]) * a) for i in range(3))
            x = cx + (k - 1) * 6 * SS
            d.ellipse([x - 2 * SS, cy - 2 * SS, x + 2 * SS, cy + 2 * SS], fill=c)
    d.text((64 * SS, 25 * SS), label, font=f_head, fill=col)


def wave(d, frame, col, x0, y0, active=True):
    for k in range(26):
        h = (4 + 22 * abs(math.sin(frame * 0.55 + k * 0.8)) * (0.4 + 0.6 * rnd.random())) if active else 3
        x = (x0 + k * 7) * SS
        d.rounded_rectangle([x, (y0 - h / 2) * SS, x + 4 * SS, (y0 + h / 2) * SS], radius=2 * SS, fill=col)


def transcript(d, nwords, dim=False):
    d.text((24 * SS, 66 * SS), "YOU", font=f_small, fill=DIM)
    lines = wrap_words(d, PROMPT[:nwords], f_txt, (W - 48) * SS)
    for i, ln in enumerate(lines):
        d.text((24 * SS, (84 + i * 17) * SS), ln, font=f_txt, fill=DIM if dim else FG)
    return 84 + len(lines) * 17


def tokens(d, ntok, y0, cur=True):
    d.text((24 * SS, y0 * SS), "AI", font=f_small, fill=ORANGE)
    x, y, lh = 24, y0 + 18, 24
    for i, t in enumerate(TOKENS[:ntok]):
        lead = t.startswith(" ")
        word = t.strip()
        tw = d.textlength(word, font=f_tok) / SS
        gap = 5 if lead else 1
        if lead or i == 0:   # wrap whole words: measure this token plus the continuation tokens after it
            j, ww = i + 1, tw
            while j < len(TOKENS) and not TOKENS[j].startswith(" "):
                ww += 1 + d.textlength(TOKENS[j], font=f_tok) / SS; j += 1
        else:
            ww = 0
        if (lead or i == 0) and x + gap + ww > W - 24:
            x, y = 24, y + lh
            gap = 0
        x += gap
        is_cur = cur and i == ntok - 1
        fill = ORANGE if is_cur else CHIP[i % 2]
        d.rounded_rectangle([(x - 2) * SS, (y - 1) * SS, (x + tw + 2) * SS, (y + 19) * SS], radius=4 * SS, fill=fill)
        d.text((x * SS, (y + 1) * SS), word, font=f_tok, fill=(26, 26, 26) if is_cur else FG)
        x += tw + 3
    return y + lh


def footer(d, text, col=DIM):
    d.text((24 * SS, (H - 28) * SS), text, font=f_small, fill=col)


frames = []
total = LISTEN + THINK + STREAM + SPEAK + HOLD
for f in range(total):
    im = Image.new("RGB", (W * SS, H * SS), BG)
    d = ImageDraw.Draw(im)
    if f < LISTEN:
        header(d, "Listening…  voice to text", TEAL, f, "mic")
        wave(d, f, TEAL, 330, 34)
        transcript(d, max(1, int(len(PROMPT) * (f + 1) / (LISTEN - 4))))
        footer(d, "1 · speech becomes text")
    elif f < LISTEN + THINK:
        g = f - LISTEN
        header(d, "Thinking…", ORANGE, g, "dots")
        y = transcript(d, len(PROMPT), dim=True)
        footer(d, "2 · the text is cut into tokens")
    elif f < LISTEN + THINK + STREAM:
        g = f - LISTEN - THINK
        header(d, "Answering…  one token at a time", ORANGE, g, "dots")
        y = transcript(d, len(PROMPT), dim=True)
        n = min(len(TOKENS), g + 1)
        tokens(d, n, y + 10)
        footer(d, f"3 · predict the next token  ·  token {n} of {len(TOKENS)}", ORANGE)
    else:
        g = f - LISTEN - THINK - STREAM
        speaking = g < SPEAK
        header(d, "Speaking…  text to voice" if speaking else "Done", TEAL, g, "spk")
        wave(d, g, TEAL, 330, 34, active=speaking)
        y = transcript(d, len(PROMPT), dim=True)
        tokens(d, len(TOKENS), y + 10, cur=False)
        footer(d, "4 · the text becomes speech again")
    frames.append(im.resize((W, H), Image.LANCZOS))

pal = [fr.convert("P", palette=Image.ADAPTIVE, colors=48) for fr in frames]
durs = [FPS_MS] * total
durs[-1] = 1800
pal[0].save(sys.argv[1], save_all=True, append_images=pal[1:], duration=durs, loop=0, optimize=True, disposal=1)
print("frames", total)
