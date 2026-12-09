#!/usr/bin/env python3
"""
SEE A VIDEO: turn any video into something Claude can actually look at.

    python3 see_video.py <youtube-url-or-local-file> [--every 5] [--cols 6] [--width 320]

Claude reads a transcript and misses everything the transcript does not say: what
is on screen, which button was clicked, what the chart showed, whether the person
is lying. This extracts frames and lays them out as CONTACT SHEETS with a
timestamp burned under each one, so Claude can flip through the whole video and
still quote the exact second something happened.

WHY CONTACT SHEETS AND NOT FRAMES. A 30 minute video at one frame a second is
1,800 images. No agent can hold that. Tiled 24-to-a-sheet (6 x 4, 320px frames,
1920px wide) it is 75 images, and at one frame every 5 seconds it is 15. That is
the whole trick: the sheet is what makes a long video fit.

PICKING A LAYOUT. Every layout below keeps sheets 1920px wide, which viewers show
without shrinking. Smaller frames give fewer, shorter sheets that cost less to
look at, but less detail. Sheets are for a 30 minute video at --every 1; divide
by N for --every N.

    --cols  --width  sheet size   sheets  good for
     4       480     1920 x 1200   113    small text: code, menus, subtitles
     6       320     1920 x  800    75    default; most on-screen text readable
     8       240     1920 x  604    57    following what happens; large text only
    12       160     1920 x  416    38    finding scene changes; text unreadable
    16       120     1920 x  328    29    quick overview; can't tell similar
                                          screens apart

Going below 120px is not worth it: the timestamp labels stop shrinking at 10px,
so their bar takes a growing share of each frame.

--every sets how short a moment can be and still get caught: 5 (the default)
suits most videos, 2 catches scene changes within 2 seconds, and 1 catches
something that is on screen for only a second, like a click or a popup.

DEPENDENCIES, deliberately minimal:
    yt-dlp   only if you pass a URL
    ffmpeg   only seeking (`-ss`) and `scale`, no fps/tile/select/drawtext
             filters, so it works with cut-down builds that lack them
    pillow   the tiling and the timestamps
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont


def sh(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw)


def find(name, extra=()):
    p = shutil.which(name)
    if p:
        return p
    for c in extra:
        for g in glob.glob(os.path.expanduser(c)):
            return g
    return None


FFMPEG = find('ffmpeg', ('~/Downloads/brand-system/node_modules/@remotion/compositor-*/ffmpeg',))
YTDLP = find('yt-dlp', ('~/.local/bin/yt-dlp',))


def env():
    e = dict(os.environ)
    if FFMPEG and 'compositor' in FFMPEG:
        e['DYLD_LIBRARY_PATH'] = os.path.dirname(FFMPEG)
    return e


def fetch(url, out):
    """Download the video AND its subtitles if any exist."""
    if not YTDLP:
        sys.exit('yt-dlp not found. pip install -U yt-dlp')
    try:
        sh([YTDLP, '-f', 'bv*[height<=720]+ba/b[height<=720]/b',
            '--write-auto-subs', '--write-subs', '--sub-langs', 'en.*',
            '--convert-subs', 'srt', '-o', os.path.join(out, 'video.%(ext)s'), url])
    except subprocess.CalledProcessError as e:
        # show yt-dlp's own reason instead of a bare traceback
        tail = '\n'.join((e.stderr or '').strip().splitlines()[-5:])
        sys.exit(f'yt-dlp failed:\n{tail}')
    vids = [f for f in glob.glob(os.path.join(out, 'video.*'))
            if not f.endswith(('.srt', '.vtt'))]
    if not vids:
        sys.exit('download produced no video')
    return vids[0]


def duration(path):
    p = subprocess.run([FFMPEG, '-i', path], capture_output=True, text=True, env=env())
    for line in p.stderr.splitlines():
        if 'Duration:' in line:
            h, m, s = line.split('Duration:')[1].split(',')[0].strip().split(':')
            return int(h) * 3600 + int(m) * 60 + float(s)
    return 0.0


def frames(path, out, every, width, dur):
    """One frame every `every` seconds, each grabbed by seeking to its exact
    time (`-ss` before `-i`, `-frames:v 1`). No fps/select filter, so it still
    works on cut-down ffmpeg builds. Output-rate `-r 1/N` was used before, but it
    duplicates the first frame and shifts every later label by several seconds."""
    d = os.path.join(out, 'frames')
    os.makedirs(d, exist_ok=True)
    for f in glob.glob(os.path.join(d, 'f*.png')):
        os.remove(f)
    got, t, i = [], 0.0, 0
    while t < dur:
        f = os.path.join(d, f'f{i:05d}.png')
        subprocess.run([FFMPEG, '-v', 'error', '-y', '-ss', f'{t:.3f}', '-i', path,
                        '-frames:v', '1', '-vf', f'scale={width}:-2', f],
                       capture_output=True, env=env())
        if os.path.exists(f):
            got.append((t, f))
        i += 1
        t = i * every
    return got


def load_font(size=22):
    for f in ('/System/Library/Fonts/Supplemental/Arial Bold.ttf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
              'DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    try:
        return ImageFont.load_default(size)  # Pillow >= 10.1 can size it
    except TypeError:
        return ImageFont.load_default()


def sheets(files, out, cols, rows):
    """Tile into contact sheets, each frame labelled with its timestamp."""
    os.makedirs(out, exist_ok=True)
    per = cols * rows
    made = []
    for s in range(0, len(files), per):
        chunk = files[s:s + per]
        with Image.open(chunk[0][1]) as im:
            w, h = im.size
        # label sized to the frame: 22px on the default 480px frame, so it
        # takes the same share of each frame at any --width
        size = max(10, round(w * 22 / 480))
        font = load_font(size)
        bar = size + max(4, round(size * 8 / 22))
        pad = max(2, round(size * 4 / 22))
        # only as many ROWS as this chunk actually fills. A part-full sheet used
        # to pad out with dead black, and an agent pays for those pixels.
        used = -(-len(chunk) // cols)
        sheet = Image.new('RGB', (cols * w, used * (h + bar)), (18, 17, 20))
        draw = ImageDraw.Draw(sheet)
        for i, (t, f) in enumerate(chunk):
            x, y = (i % cols) * w, (i // cols) * (h + bar)
            with Image.open(f) as im:
                sheet.paste(im, (x, y))
            draw.text((x + pad * 2, y + h + pad), f'{int(t)//60:02d}:{int(t)%60:02d}',
                      fill=(255, 182, 142), font=font)
        p = os.path.join(out, f'sheet{s//per:03d}.png')
        sheet.save(p, optimize=True)
        made.append(p)
    return made


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('target')
    ap.add_argument('--every', type=float, default=5, help='seconds between frames')
    ap.add_argument('--cols', type=int, default=6)
    ap.add_argument('--rows', type=int, default=4)
    ap.add_argument('--width', type=int, default=320, help='px per frame')
    ap.add_argument('--out', default='eyes_out')
    a = ap.parse_args()

    if not FFMPEG:
        sys.exit('ffmpeg not found. brew install ffmpeg')
    os.makedirs(a.out, exist_ok=True)

    if a.target.startswith(('http://', 'https://')):
        print('downloading...')
        video = fetch(a.target, a.out)
    else:
        video = a.target

    dur = duration(video)
    if not dur:
        sys.exit('could not read the video duration')
    print(f'extracting 1 frame every {a.every}s...')
    fs = frames(video, a.out, a.every, a.width, dur)
    if not fs:
        sys.exit('ffmpeg produced no frames')

    sh_dir = os.path.join(a.out, 'sheets')
    made = sheets(fs, sh_dir, a.cols, a.rows)

    srt = glob.glob(os.path.join(a.out, '*.srt'))
    meta = {'video': video, 'duration_s': round(dur, 1), 'frames': len(fs),
            'sheets': made, 'seconds_per_frame': a.every,
            'frames_per_sheet': a.cols * a.rows,
            'transcript': srt[0] if srt else None}
    with open(os.path.join(a.out, 'eyes.json'), 'w') as fh:
        json.dump(meta, fh, indent=1)

    print(f'\n  {dur/60:.1f} min video -> {len(fs)} frames -> {len(made)} contact sheets')
    print(f'  transcript: {srt[0] if srt else "none found"}')
    print(f'  read these: {sh_dir}/sheet*.png')


if __name__ == '__main__':
    main()
