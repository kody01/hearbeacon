import asyncio
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import threading
import time
import wave
from pathlib import Path

import edge_tts
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

NEURAL_VOICE = "en-US-AriaNeural"

ROOT = Path(__file__).resolve().parent
MEDIA_DIR = ROOT / "media"
SCENES_DIR = MEDIA_DIR / "scenes"
LOGO_PATH = ROOT / "assets" / "logo-mark.jpg"

WIDTH, HEIGHT = 1280, 720
FPS = 25
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

# Brand palette matching styles.css
BG_DARK = (15, 21, 20)
BG_DARK_CARD = (23, 32, 30)
BG_LIGHT = (236, 239, 233)
BORDER_DARK = (49, 66, 62)
TEAL = (21, 122, 110)
TEAL_BRIGHT = (57, 184, 167)
AMBER = (199, 119, 0)
AMBER_BRIGHT = (242, 169, 59)
RED = (196, 39, 39)
INK_LIGHT = (241, 245, 243)
MUTED_LIGHT = (164, 181, 175)
INK_DARK = (22, 32, 29)
MUTED_DARK = (80, 96, 90)


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "C:/Windows/Fonts/segoeuib.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "C:/Windows/Fonts/calibrib.ttf",
        ]
        if bold
        else [
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/calibri.ttf",
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


FONT_MONO_PATH = "C:/Windows/Fonts/consola.ttf"


def load_mono(size: int) -> ImageFont.FreeTypeFont:
    if os.path.exists(FONT_MONO_PATH):
        return ImageFont.truetype(FONT_MONO_PATH, size)
    return load_font(size)


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int) -> list[str]:
    words = text.split()
    lines = []
    current = ""
    for w in words:
        trial = f"{current} {w}".strip()
        if draw.textlength(trial, font=font) <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = w
    if current:
        lines.append(current)
    return lines


def paste_rounded_logo(canvas: Image.Image, xy: tuple[int, int], size: int, radius: int):
    logo = Image.open(LOGO_PATH).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    canvas.paste(logo, xy, mask)


def generate_tts_wav(text: str, out_wav: Path) -> float:
    """Generate natural neural English speech via edge-tts, convert to WAV for exact timing."""
    out_mp3 = out_wav.with_suffix(".mp3")

    async def _run():
        last_err = None
        for attempt in range(4):
            try:
                comm = edge_tts.Communicate(text=text, voice=NEURAL_VOICE, rate="-3%")
                await comm.save(str(out_mp3))
                return
            except Exception as err:
                last_err = err
                await asyncio.sleep(1.0 * (attempt + 1))
        raise last_err

    asyncio.run(_run())

    subprocess.run(
        [
            FFMPEG,
            "-y",
            "-i", str(out_mp3),
            "-ar", "44100",
            "-ac", "2",
            str(out_wav),
        ],
        check=True,
        capture_output=True,
    )
    with wave.open(str(out_wav), "rb") as wf:
        frames = wf.getnframes()
        rate = wf.getframerate()
    return frames / float(rate)


def add_caption_bar(img: Image.Image, caption: str, tag: str) -> Image.Image:
    out = img.copy().convert("RGBA")
    overlay = Image.new("RGBA", out.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # Bottom scrim bar (solid dark so UI text never bleeds behind subtitles)
    bar_h = 88
    d.rectangle((0, HEIGHT - bar_h, WIDTH, HEIGHT), fill=(15, 21, 20, 252))
    d.rectangle((0, HEIGHT - bar_h, WIDTH, HEIGHT - bar_h + 2), fill=(57, 184, 167, 255))

    tag_font = load_mono(15)
    cap_font = load_font(20, bold=False)

    # Tag pill
    tag_w = int(d.textlength(tag, font=tag_font)) + 24
    d.rounded_rectangle((28, HEIGHT - 66, 28 + tag_w, HEIGHT - 38), radius=14, fill=TEAL_BRIGHT)
    d.text((40, HEIGHT - 62), tag, font=tag_font, fill=INK_DARK)

    # Caption lines
    lines = wrap_text(d, caption, cap_font, WIDTH - tag_w - 86)
    y = HEIGHT - 68 if len(lines) > 1 else HEIGHT - 56
    for line in lines[:2]:
        d.text((48 + tag_w, y), line, font=cap_font, fill=INK_LIGHT)
        y += 28

    return Image.alpha_composite(out, overlay).convert("RGB")


def make_title_slide(out_path: Path):
    img = Image.new("RGB", (WIDTH, HEIGHT), BG_DARK)
    d = ImageDraw.Draw(img)

    # Subtle concentric radar rings on the right
    cx, cy = 980, 360
    for r, col in [(130, (28, 52, 48)), (210, (24, 42, 39)), (290, (20, 34, 32)), (370, (18, 28, 27))]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=col, width=2)
    paste_rounded_logo(img, (cx - 105, cy - 105), 210, 42)

    # Left content
    badge_font = load_mono(18)
    title_font = load_font(68, bold=True)
    sub_font = load_font(28, bold=False)
    meta_font = load_font(20, bold=False)

    d.rounded_rectangle((84, 150, 490, 194), radius=22, fill=(18, 51, 46), outline=TEAL_BRIGHT, width=2)
    d.text((108, 161), "AI FOR PEOPLE · ACCESSIBILITY", font=badge_font, fill=TEAL_BRIGHT)

    d.text((84, 224), "HearBeacon", font=title_font, fill=INK_LIGHT)
    d.text((84, 316), "See the sounds that matter.", font=sub_font, fill=AMBER_BRIGHT)

    desc = (
        "Local-first ambient sound radar and priority alert companion "
        "for Deaf and Hard-of-Hearing users — zero audio leaves your device."
    )
    y = 382
    for line in wrap_text(d, desc, meta_font, 650):
        d.text((84, y), line, font=meta_font, fill=MUTED_LIGHT)
        y += 32

    d.text((84, 525), "12 Days of AI Hackathon  |  Westwood AI Club", font=load_mono(17), fill=MUTED_LIGHT)
    img.save(out_path, "PNG")


def make_problem_slide(out_path: Path):
    img = Image.new("RGB", (WIDTH, HEIGHT), BG_DARK)
    d = ImageDraw.Draw(img)

    d.text((84, 88), "THE PROBLEM", font=load_mono(18), fill=AMBER_BRIGHT)
    d.text((84, 124), "Everyday safety runs on sound.", font=load_font(52, bold=True), fill=INK_LIGHT)

    cards = [
        ("01", "Missed critical cues", "Smoke alarms, sirens, boiling kettles, and knocks have no visual backup when you cannot hear.", RED),
        ("02", "Cloud privacy risk", "Many sound-captioning tools stream continuous microphone audio to external servers and fail offline.", AMBER_BRIGHT),
        ("03", "Alert fatigue", "Treating every sound with the same urgency creates constant noise instead of calm awareness.", TEAL_BRIGHT),
    ]
    x = 84
    card_w = 344
    for num, heading, body, accent in cards:
        d.rounded_rectangle((x, 240, x + card_w, 520), radius=18, fill=BG_DARK_CARD, outline=BORDER_DARK, width=2)
        d.rectangle((x, 240, x + card_w, 246), fill=accent)
        d.text((x + 28, 274), num, font=load_mono(22), fill=accent)
        d.text((x + 28, 316), heading, font=load_font(25, bold=True), fill=INK_LIGHT)
        y = 368
        for line in wrap_text(d, body, load_font(19), card_w - 56):
            d.text((x + 28, y), line, font=load_font(19), fill=MUTED_LIGHT)
            y += 28
        x += card_w + 40

    img.save(out_path, "PNG")


def make_architecture_slide(out_path: Path):
    img = Image.new("RGB", (WIDTH, HEIGHT), BG_DARK)
    d = ImageDraw.Draw(img)

    d.text((84, 78), "HOW IT WORKS & IMPACT", font=load_mono(18), fill=TEAL_BRIGHT)
    d.text((84, 114), "100% local DSP. Zero cloud audio.", font=load_font(48, bold=True), fill=INK_LIGHT)

    steps = [
        ("Adaptive floor", "2-second room calibration learns AC, fan, and traffic baseline to prevent false alerts.", TEAL_BRIGHT),
        ("Web Audio FFT", "Extracts RMS dB, peak Hz, spectral centroid, ZCR, and harmonic purity locally in memory.", AMBER_BRIGHT),
        ("Priority cues", "Separates Life Safety (red strobe), Home & Care (amber), and Social (blue) events.", RED),
    ]
    x = 84
    cw = 344
    for title, body, accent in steps:
        d.rounded_rectangle((x, 210, x + cw, 405), radius=16, fill=BG_DARK_CARD, outline=accent, width=2)
        d.text((x + 24, 240), title, font=load_font(25, bold=True), fill=INK_LIGHT)
        y = 286
        for line in wrap_text(d, body, load_font(18), cw - 48):
            d.text((x + 24, y), line, font=load_font(18), fill=MUTED_LIGHT)
            y += 27
        x += cw + 40

    # Roadmap bar
    d.rounded_rectangle((84, 444, WIDTH - 84, 580), radius=16, fill=BG_DARK_CARD, outline=BORDER_DARK, width=2)
    d.text((112, 468), "NEXT ROADMAP", font=load_mono(16), fill=TEAL_BRIGHT)
    d.text(
        (112, 502),
        "On-device YAMNet ML model   ·   Mobile PWA haptics   ·   Smart-bulb safety flash integration",
        font=load_font(22, bold=True),
        fill=INK_LIGHT,
    )
    d.text(
        (112, 538),
        "Open web app  ·  No backend  ·  No API keys  ·  Accessible Daylight & Bedside modes",
        font=load_font(18),
        fill=MUTED_LIGHT,
    )

    paste_rounded_logo(img, (WIDTH - 164, 68), 80, 18)
    img.save(out_path, "PNG")


def make_thumbnail(app_shot_path: Path, out_path: Path):
    """Create a crisp 1280x720 Devpost gallery thumbnail."""
    img = Image.new("RGB", (WIDTH, HEIGHT), BG_DARK)
    d = ImageDraw.Draw(img)

    # Left column: logo + bold headline + track pill
    paste_rounded_logo(img, (68, 72), 92, 22)
    d.text((180, 82), "HearBeacon", font=load_font(42, bold=True), fill=INK_LIGHT)
    d.text((180, 130), "Local ambient sound radar", font=load_font(20), fill=TEAL_BRIGHT)

    d.rounded_rectangle((68, 210, 420, 250), radius=20, fill=(18, 51, 46), outline=TEAL_BRIGHT, width=2)
    d.text((90, 220), "AI FOR PEOPLE · ACCESSIBILITY", font=load_mono(15), fill=TEAL_BRIGHT)

    d.text((68, 286), "See the sounds", font=load_font(54, bold=True), fill=INK_LIGHT)
    d.text((68, 348), "that matter.", font=load_font(54, bold=True), fill=AMBER_BRIGHT)

    sub = "100% local Web Audio FFT radar, priority visual alerts & Quiet Digest."
    y = 438
    for line in wrap_text(d, sub, load_font(23), 430):
        d.text((68, y), line, font=load_font(23), fill=MUTED_LIGHT)
        y += 33

    # Feature chips
    d.rounded_rectangle((68, 560, 228, 598), radius=19, fill=BG_DARK_CARD, outline=BORDER_DARK, width=2)
    d.text((88, 569), "Zero cloud audio", font=load_mono(14), fill=INK_LIGHT)
    d.rounded_rectangle((242, 560, 412, 598), radius=19, fill=BG_DARK_CARD, outline=BORDER_DARK, width=2)
    d.text((262, 569), "Emergency strobe", font=load_mono(14), fill=AMBER_BRIGHT)

    # Right column: framed live screenshot
    shot = Image.open(app_shot_path).convert("RGB").resize((690, 430), Image.Resampling.LANCZOS)
    mask = Image.new("L", (690, 430), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 689, 429), radius=18, fill=255)
    frame_x, frame_y = 532, 145
    d.rounded_rectangle((frame_x - 3, frame_y - 3, frame_x + 693, frame_y + 433), radius=20, outline=TEAL_BRIGHT, width=3)
    img.paste(shot, (frame_x, frame_y), mask)

    d.text((532, 602), "12 Days of AI Hackathon  ·  Live Web Prototype", font=load_mono(15), fill=MUTED_LIGHT)
    img.save(out_path, "PNG")


def encode_image_clip(img_path: Path, wav_path: Path, out_mp4: Path, extra_tail: float = 0.6):
    with wave.open(str(wav_path), "rb") as wf:
        audio_dur = wf.getnframes() / float(wf.getframerate())
    dur = audio_dur + extra_tail
    cmd = [
        FFMPEG,
        "-y",
        "-loop", "1",
        "-i", str(img_path),
        "-i", str(wav_path),
        "-t", f"{dur:.3f}",
        "-vf", f"scale={WIDTH}:{HEIGHT},format=yuv420p",
        "-r", str(FPS),
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-c:a", "aac",
        "-b:a", "128k",
        "-ar", "44100",
        "-ac", "2",
        "-shortest",
        str(out_mp4),
    ]
    # Note: remove -shortest when padding tail via apad so the last word never gets clipped
    cmd = [
        FFMPEG,
        "-y",
        "-loop", "1",
        "-i", str(img_path),
        "-i", str(wav_path),
        "-filter_complex", f"[1:a]apad=pad_dur={extra_tail}[a]",
        "-map", "0:v",
        "-map", "[a]",
        "-t", f"{dur:.3f}",
        "-vf", f"scale={WIDTH}:{HEIGHT},format=yuv420p",
        "-r", str(FPS),
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "22",
        "-c:a", "aac",
        "-b:a", "128k",
        "-ar", "44100",
        "-ac", "2",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, capture_output=True)


def concat_clips(clips: list[Path], out_mp4: Path):
    list_file = SCENES_DIR / "concat.txt"
    with list_file.open("w", encoding="utf-8") as f:
        for c in clips:
            f.write(f"file '{str(c).replace(os.sep, '/')}'\n")
    cmd = [
        FFMPEG,
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", str(list_file),
        "-c", "copy",
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, capture_output=True)


def start_static_server(directory: Path):
    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def capture_app_screenshots(url: str) -> dict[str, Path]:
    shots = {}
    with sync_playwright() as p:
        browser = None
        for channel in ("msedge", "chrome", None):
            try:
                browser = p.chromium.launch(channel=channel) if channel else p.chromium.launch()
                break
            except Exception:
                continue
        if browser is None:
            raise RuntimeError("No Chromium/Chrome/Edge browser executable found for Playwright.")
        context = browser.new_context(viewport={"width": WIDTH, "height": HEIGHT})
        page = context.new_page()
        page.goto(url, wait_until="networkidle")
        page.wait_for_timeout(700)

        # Silent simulation so headless run is fast & clean, then scroll back to top
        page.check("#mute-synth-audio")
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(300)

        # 1. Daylight home view (top of page)
        p_home = SCENES_DIR / "shot_home.png"
        page.screenshot(path=str(p_home))
        shots["home"] = p_home

        # 2. Doorbell cue active (amber, keep top of page visible)
        page.locator('button[data-scenario="doorbell"]').dispatch_event("click")
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(650)
        p_doorbell = SCENES_DIR / "shot_doorbell.png"
        page.screenshot(path=str(p_doorbell))
        shots["doorbell"] = p_doorbell

        # 3. Smoke alarm strobe overlay
        page.locator('button[data-scenario="smoke_alarm"]').dispatch_event("click")
        page.wait_for_timeout(450)
        p_strobe = SCENES_DIR / "shot_strobe.png"
        page.screenshot(path=str(p_strobe))
        shots["strobe"] = p_strobe

        # Dismiss strobe
        page.click("#dismiss-strobe-btn")
        page.wait_for_timeout(300)

        # 4. Trigger baby cry for richer Quiet Digest
        page.locator('button[data-scenario="baby_cry"]').dispatch_event("click")
        page.wait_for_timeout(500)

        # 5. Switch to Bedside dark mode (top view)
        page.click("#theme-toggle")
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(350)
        p_bedside = SCENES_DIR / "shot_bedside.png"
        page.screenshot(path=str(p_bedside))
        shots["bedside"] = p_bedside

        # 6. Quiet Digest section in Bedside mode
        page.evaluate("document.querySelector('.digest-section').scrollIntoView({ behavior: 'instant' })")
        page.wait_for_timeout(300)
        p_digest = SCENES_DIR / "shot_digest.png"
        page.screenshot(path=str(p_digest))
        shots["digest"] = p_digest

        browser.close()
    return shots


def main():
    if SCENES_DIR.exists():
        shutil.rmtree(SCENES_DIR)
    SCENES_DIR.mkdir(parents=True, exist_ok=True)

    print("1/4 Starting local server and capturing live HearBeacon views...")
    httpd, port = start_static_server(ROOT)
    try:
        shots = capture_app_screenshots(f"http://127.0.0.1:{port}/index.html")
    finally:
        httpd.shutdown()

    print("2/4 Generating branded title, problem, architecture slides & Devpost thumbnail...")
    title_img = SCENES_DIR / "slide_title.png"
    problem_img = SCENES_DIR / "slide_problem.png"
    arch_img = SCENES_DIR / "slide_arch.png"
    make_title_slide(title_img)
    make_problem_slide(problem_img)
    make_architecture_slide(arch_img)

    thumbnail_path = MEDIA_DIR / "hearbeacon-thumbnail.png"
    make_thumbnail(shots["home"], thumbnail_path)

    scenes = [
        (
            "01_intro",
            title_img,
            "INTRO",
            "Hi! This is HearBeacon, built for the 12 Days of AI Hackathon in the AI for People track. "
            "It is a local-first ambient sound radar designed for Deaf and Hard-of-Hearing users, "
            "turning critical sounds into calm, prioritized visual alerts right in the browser.",
        ),
        (
            "02_problem",
            problem_img,
            "PROBLEM",
            "Everyday safety assumes you can hear smoke alarms, sirens, boiling kettles, or someone knocking. "
            "Existing apps often stream continuous microphone audio to the cloud, fail offline, "
            "or trigger constant alert fatigue by treating every noise equally.",
        ),
        (
            "03_overview",
            shots["home"],
            "LIVE DEMO",
            "Here is HearBeacon running live in Daylight mode. "
            "At the center is a real-time circular acoustic radar paired with an adaptive noise floor calibrator. "
            "On the right is the built-in Sound Lab, which synthesizes realistic household cues so anyone can test alerts immediately.",
        ),
        (
            "04_doorbell",
            shots["doorbell"],
            "HOME CUE",
            "Watch what happens when a doorbell rings. "
            "HearBeacon classifies the two-tone chime, pulses the radar in calm amber, "
            "and displays a clear Home cue action card with peak frequency, signal margin, and confidence.",
        ),
        (
            "05_smoke_alarm",
            shots["strobe"],
            "SAFETY ALERT",
            "Now compare that with a life-safety event like a smoke alarm at 3.1 kilohertz. "
            "HearBeacon immediately takes over with a high-contrast visual strobe and unmistakable safety instructions, "
            "dismissible with one click or the Escape key.",
        ),
        (
            "06_bedside",
            shots["bedside"],
            "BEDSIDE MODE",
            "For nighttime or low-light environments, Bedside mode switches to a glare-free high-contrast dark palette. "
            "You also get Comfort Type spacing, full keyboard shortcuts, and an adjustable decibel margin to ignore background noise.",
        ),
        (
            "07_digest",
            shots["digest"],
            "QUIET DIGEST",
            "Everything you miss while focused or sleeping is saved in the Quiet Digest. "
            "It automatically summarizes your events, lets you filter by Safety, Home, or Social cues, and exports cleanly to JSON.",
        ),
        (
            "08_arch",
            arch_img,
            "HOW IT WORKS",
            "Under the hood, HearBeacon runs Web Audio FFT analysis directly in memory with zero backend and zero API keys. "
            "Raw audio never leaves your device. Next, I plan to add an on-device YAMNet model, mobile haptics, and smart-bulb alerts. "
            "Thank you for watching!",
        ),
    ]

    print("3/4 Synthesizing English narration and rendering scenes...")
    clips = []
    total_sec = 0.0
    for scene_id, base_img, tag, narration in scenes:
        raw_img = Image.open(base_img)
        captioned = add_caption_bar(raw_img, narration, tag) if not scene_id.startswith(("01_",)) else raw_img
        cap_path = SCENES_DIR / f"{scene_id}.png"
        captioned.save(cap_path, "PNG")

        wav_path = SCENES_DIR / f"{scene_id}.wav"
        dur = generate_tts_wav(narration, wav_path)
        total_sec += dur + 0.6

        mp4_path = SCENES_DIR / f"{scene_id}.mp4"
        encode_image_clip(cap_path, wav_path, mp4_path, extra_tail=0.6)
        clips.append(mp4_path)
        print(f"   - {scene_id}: {dur + 0.6:.1f}s")

    print("4/4 Concatenating final Devpost demo video...")
    final_mp4 = MEDIA_DIR / "hearbeacon-demo.mp4"
    concat_clips(clips, final_mp4)

    size_mb = final_mp4.stat().st_size / (1024 * 1024)
    print(f"\nDONE! Video: {final_mp4} ({total_sec:.1f}s, {size_mb:.2f} MB)")
    print(f"DONE! Thumbnail: {thumbnail_path}")


if __name__ == "__main__":
    main()
