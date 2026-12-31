#!/usr/bin/env python3
"""Draws ../llm-chart-generations.svg: S (edge cases) by Claude generation against the converter.
Usage: python3 chart-generations.py
Numbers: coverage-report.md, "Claude 5.6 at effort medium" (scoring v1, as in article 2)."""
import os

GENS = ['5', '5.5', '5.6']
# (S, wrong chains) per generation
LINES = [('Opus', '#2a78d6', [(62.5, 6), (83.6, 1), (88.6, 3)], -1),
         ('Sonnet', '#eb6834', [(56.5, 12), (64.0, 5), (85.9, 7)], 1)]
CONV = 93.6
W, H = 1180, 520
# output tokens (thinking), minutes, cost per run, per generation
RUNS = {'Opus': [('70k (24k)', 11.6, 3.11), ('80k (36k)', 10.8, 2.70), ('53k (11k)', 5.9, 1.94)],
        'Sonnet': [('140k (81k)', 21.8, 2.27), ('54k (12k)', 4.6, 0.99), ('52k (10k)', 4.4, 0.95)]}
X = [150, 400, 650]
def py(s): return 390 - (s - 40) * 300 / 60

o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="-apple-system, Segoe UI, Helvetica, Arial, sans-serif">',
     f'<rect width="{W}" height="{H}" fill="#fcfcfb"/>',
     '<text x="60" y="38" font-size="20" font-weight="600" fill="#0b0b0b">Edge-case score by Claude generation</text>',
     '<text x="60" y="60" font-size="12" fill="#52514e">S, 0–100; under each score: wrong chains in the run</text>']
for s in range(40, 101, 20):
    o.append(f'<line x1="60" x2="740" y1="{py(s)}" y2="{py(s)}" stroke="#ebeae4"/><text x="50" y="{py(s)+4}" font-size="11" fill="#7a7872" text-anchor="end">{s}</text>')
for x, g in zip(X, GENS):
    o.append(f'<text x="{x}" y="420" font-size="14" font-weight="600" fill="#52514e" text-anchor="middle">{g}</text>')
o.append(f'<line x1="60" x2="740" y1="{py(CONV)}" y2="{py(CONV)}" stroke="#0b0b0b" stroke-dasharray="5 5"/>'
         f'<text x="66" y="{py(CONV)-8}" font-size="12" font-weight="600" fill="#0b0b0b">Converter: {CONV}, 0 wrong chains</text>')
for name, color, pts, side in LINES:
    path = ' '.join(f'{x},{py(s):.1f}' for x, (s, _) in zip(X, pts))
    o.append(f'<polyline points="{path}" fill="none" stroke="{color}" stroke-width="3"/>')
    for x, (s, wrong) in zip(X, pts):
        y = py(s)
        ty = y - 26 if side < 0 else y + 22
        tx = x
        if x == X[-1] and side < 0: tx, ty = x + 46, y - 2   # clear of the converter line
        o.append(f'<circle cx="{x}" cy="{y:.1f}" r="6" fill="{color}" stroke="#fcfcfb" stroke-width="2"/>'
                 f'<text x="{tx}" y="{ty:.1f}" font-size="14" font-weight="600" fill="{color}" text-anchor="middle">{s}</text>'
                 f'<text x="{tx}" y="{ty+14:.1f}" font-size="11" fill="#7a7872" text-anchor="middle">{wrong} wrong</text>')
def cells(y, a, b, c, fill, size):
    return ''.join(f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="end">{v}</text>' for x, v in ((1010, a), (1070, b), (1140, c)))
o.append(cells(100, 'output tokens (thinking)', 'min', 'cost', '#7a7872', 12))
y = 134
for name, color, _, _ in LINES:
    o.append(f'<circle cx="790" cy="{y-4}" r="6" fill="{color}"/><text x="804" y="{y}" font-size="13" font-weight="600" fill="#0b0b0b">{name}</text>')
    for gen, (tok, mins, cost) in zip(GENS, RUNS[name]):
        y += 22
        o.append(f'<text x="804" y="{y}" font-size="13" fill="#52514e">{gen}</text>' + cells(y, tok, mins, f'${cost:.2f}', '#52514e', 13))
    y += 36
o.append('<text x="60" y="495" font-size="12" fill="#7a7872">S = score on edge cases (0–100). R = score on real-world locators (0–100), stays at 92–95 for every point. 678 locators per run.</text>')
o.append('</svg>')
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'llm-chart-generations.svg'), 'w').write('\n'.join(o) + '\n')
