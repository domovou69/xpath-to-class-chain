#!/usr/bin/env python3
"""Draws ../llm-chart-generations.svg: S (edge cases) by Claude generation against the converter,
with output tokens, time and cost per run. Same size and type as llm-chart-efforts.svg.
Usage: python3 chart-generations.py
Numbers: coverage-report.md, "Claude 5.6 at effort medium" (scoring v1, as in article 2)."""
import os

GENS = ['5', '5.5', '5.6']
# per generation: S, wrong chains, output tokens (thinking), minutes, cost
LINES = [('Opus', 'opus', [(62.5, 6, '70k (24k)', 11.6, 3.11), (83.6, 1, '80k (36k)', 10.8, 2.70), (88.6, 3, '53k (11k)', 5.9, 1.94)]),
         ('Sonnet', 'sonnet', [(56.5, 12, '140k (81k)', 21.8, 2.27), (64.0, 5, '54k (12k)', 4.6, 0.99), (85.9, 7, '52k (10k)', 4.4, 0.95)])]
CONV = 93.6
X = [128, 256, 385]
def py(s): return 344 - (s - 40) * 274 / 60

def text(x, y, s, cls, anchor='start'): return f'<text class="{cls}" x="{x}" y="{y:.1f}" text-anchor="{anchor}">{s}</text>'
def row(y, tok, mins, cost, cls): return text(660, y, tok, cls, 'end') + text(728, y, mins, cls, 'end') + text(800, y, cost, cls, 'end')

o = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 446" width="840" height="446" role="img" aria-label="Edge-case score by Claude generation">',
     '''<style>
  svg { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
  .t1 { fill: #0b0b0b; font-size: 16px; font-weight: 600; }
  .t2 { fill: #898781; font-size: 11px; }
  .sub { fill: #52514e; font-size: 12px; }
  .hd { fill: #52514e; font-size: 12px; font-weight: 700; }
  .lab { fill: #52514e; font-size: 13px; }
  .name { fill: #0b0b0b; font-size: 13px; font-weight: 600; }
  .v { font-size: 13px; font-weight: 600; }
  .grid { stroke: #e1e0d9; } .axis { stroke: #c3c2b7; } .ref { stroke: #0b0b0b; stroke-dasharray: 4 4; }
  .c-opus { fill: #2a78d6; } .c-sonnet { fill: #eb6834; } .dot { stroke: #fcfcfb; stroke-width: 2; }
  .l-opus { stroke: #2a78d6; } .l-sonnet { stroke: #eb6834; }
</style>''',
     '<rect width="840" height="446" rx="8" fill="#fcfcfb"/>',
     text(70, 28, 'Edge-case score by Claude generation', 't1'),
     text(70, 48, 'S, 0–100; under each score: wrong chains in the run', 'sub')]
for s in range(40, 101, 20):
    o.append(f'<line class="grid" x1="70" x2="430" y1="{py(s):.1f}" y2="{py(s):.1f}"/>' + text(62, py(s) + 4, s, 't2', 'end'))
o.append('<line class="axis" x1="70" x2="430" y1="344" y2="344"/><line class="axis" x1="70" x2="70" y1="70" y2="344"/>')
o += [text(x, 364, g, 'name', 'middle') for x, g in zip(X, GENS)]
o.append(text(256, 384, 'Claude generation', 't2', 'middle'))
o.append(f'<line class="ref" x1="70" x2="430" y1="{py(CONV):.1f}" y2="{py(CONV):.1f}"/>'
         + text(76, py(CONV) - 8, f'<tspan class="name">Converter</tspan> S {CONV} · 0 wrong · free', 'sub'))
for name, key, pts in LINES:
    o.append(f'<polyline class="l-{key}" fill="none" stroke-width="2" points="' + ' '.join(f'{x},{py(p[0]):.1f}' for x, p in zip(X, pts)) + '"/>')
    for x, (s, wrong, *_) in zip(X, pts):
        y = py(s)
        tx, ty = x, y - 24 if key == 'opus' else y + 21
        if key == 'opus' and x == X[-1]: tx, ty = x + 33, y - 3   # clear of the converter line
        if key == 'opus' and x == X[0]: tx, ty = x - 25, y - 7   # clear of its own line
        o.append(f'<circle class="dot c-{key}" cx="{x}" cy="{y:.1f}" r="6"/>'
                 + text(tx, ty, s, f'v c-{key}', 'middle') + text(tx, ty + 13, f'{wrong} wrong', 't2', 'middle'))
o.append(row(76, 'output tokens (thinking)', 'min', 'cost', 'hd'))
y = 104
for name, key, pts in LINES:
    o.append(f'<circle class="c-{key}" cx="480" cy="{y - 4}" r="6"/>' + text(492, y, name, 'name'))
    for gen, (_, _, tok, mins, cost) in zip(GENS, pts):
        y += 22
        o.append(text(492, y, f'{name} {gen}', 'lab') + row(y, tok, mins, f'${cost:.2f}', 'lab'))
    y += 34
o.append(text(70, 426, '<tspan font-weight="600">S</tspan> = score on edge cases (0–100). <tspan font-weight="600">R</tspan> = score on real-world locators (0–100), stays at 92–95 for every point. 678 locators per run.', 't2'))
o.append('</svg>')
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'llm-chart-generations.svg'), 'w').write('\n'.join(o) + '\n')
