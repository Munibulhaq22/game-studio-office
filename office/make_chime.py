"""Generate the office sounds in web/: one soft marimba-like family in C major.

Standard library only. Adjust the settings below and run:  python make_chime.py
"""
import math
import struct
import wave
from pathlib import Path

RATE = 44100
ATTACK = 0.008       # seconds, raised-cosine fade-in per note (no click)

# Frequencies in Hz (C major, so any two sounds agree with each other)
C5, D5, E5, G5, A5, C6 = 523.25, 587.33, 659.25, 783.99, 880.00, 1046.50

# (frequency ratio, level, decay multiplier). A marimba bar has a strong
# fundamental and a 4th harmonic that dies fast; the 10th is the mallet "knock".
PARTIALS = [(1.0, 1.00, 1.00), (2.0, 0.06, 0.60), (4.0, 0.14, 0.25), (10.0, 0.015, 0.08)]

# name: (length s, final fade s, loudness dBFS, notes as (freq, start s, level, decay s))
# Loudness is the RMS of the loudest 100 ms. Frequent sounds are shorter and softer.
SOUNDS = {
    "done":  (0.85, 0.15, -20.0, [(E5, 0.00, 0.70, 0.13), (G5, 0.10, 0.80, 0.14), (C6, 0.20, 1.00, 0.20)]),
    "ask":   (0.70, 0.12, -19.5, [(G5, 0.00, 0.90, 0.13), (A5, 0.20, 1.00, 0.18)]),
    "error": (0.40, 0.08, -20.5, [(E5, 0.00, 1.00, 0.08), (C5, 0.13, 0.95, 0.10)]),
    "start": (0.26, 0.06, -22.0, [(C5, 0.00, 0.80, 0.05), (D5, 0.07, 1.00, 0.07)]),
    "sent":  (0.13, 0.03, -22.0, [(G5, 0.00, 1.00, 0.035)]),
}

OUT = Path(__file__).resolve().parent / "web"


def fade(x):
    """Smooth 0..1 ramp for x in 0..1."""
    x = min(max(x, 0.0), 1.0)
    return 0.5 - 0.5 * math.cos(math.pi * x)


def render(length, release, loudness, notes):
    total = round(length * RATE)
    mix = [0.0] * total
    for freq, start, level, tau in notes:
        first = round(start * RATE)
        for i in range(first, total):
            t = (i - first) / RATE
            tone = sum(
                amp * math.exp(-t / (tau * d)) * math.sin(2 * math.pi * freq * ratio * t)
                for ratio, amp, d in PARTIALS
            )
            mix[i] += level * fade(t / ATTACK) * tone
    for i in range(total):
        mix[i] *= fade((total - 1 - i) / (release * RATE))
    window = round(0.1 * RATE)
    power = [s * s for s in mix]
    loudest = max(sum(power[i:i + window]) for i in range(0, total - window + 1, 441))
    gain = 32767 * 10 ** (loudness / 20) / math.sqrt(loudest / window)
    return [round(s * gain) for s in mix]


def main():
    OUT.mkdir(exist_ok=True)
    for name, settings in SOUNDS.items():
        samples = render(*settings)
        with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes(struct.pack(f"<{len(samples)}h", *samples))
        peak = 20 * math.log10(max(map(abs, samples)) / 32767)
        print(f"{name}.wav  {len(samples) / RATE:.3f} s  peak {peak:.1f} dBFS  loudness {settings[2]} dBFS")


if __name__ == "__main__":
    main()
