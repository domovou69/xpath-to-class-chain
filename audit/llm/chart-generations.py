#!/usr/bin/env python3
"""Draws ../llm-chart-generations.svg: S (edge cases) by Claude generation against the converter,
with wrong chains (real and edge), output tokens, time and cost per run. Same size and type as llm-chart-efforts.svg.
Usage: python3 chart-generations.py
Numbers: coverage-report.md, "Claude 5.6 at effort medium" (scoring v1, as in article 2)."""
import os

GENS = ['4.6', '5', '5.5', '5.6']
# per generation: S, wrong chains (real, edge), skipped edge cases that have a chain, output tokens (thinking), minutes, cost
# release months per generation (press coverage and anthropic.com); Sonnet 5 came in June, Opus 5 in July
DATES = ['Feb 2026', 'Jun–Jul 2026', 'Sep 2026', 'Dec 2026']
LINES = [('Opus', 'opus', [(51.5, (6, 5), 24, '166k (120k)', 47.1, 5.75), (62.5, (3, 3), 16, '70k (24k)', 11.6, 3.11), (83.6, (0, 1), 8, '80k (36k)', 10.8, 2.70), (88.6, (0, 3), 2, '53k (11k)', 5.9, 1.94)]),
         ('Sonnet', 'sonnet', [(48.9, (26, 13), 19, '86k (51k)', 23.1, 2.58), (56.5, (2, 10), 17, '140k (81k)', 21.8, 2.27), (64.0, (0, 5), 12, '54k (12k)', 4.6, 0.99), (85.9, (2, 5), 3, '52k (10k)', 4.4, 0.95)])]
CONV = 93.6
X = [108, 190, 272, 354]
def py(s): return 344 - (s - 40) * 274 / 60

def text(x, y, s, cls, anchor='start'): return f'<text class="{cls}" x="{x}" y="{y:.1f}" text-anchor="{anchor}">{s}</text>'
def row(y, skip, edge, real, tok, mins, cost, cls):
    return ''.join(text(x, y, v, cls, 'end') for x, v in zip((544, 590, 638, 746, 782, 826), (skip, edge, real, tok, mins, cost)))

o = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 446" width="840" height="446" role="img" aria-label="Do you still need a converter? Mostly not">',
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
     text(70, 28, 'Do you still need a converter? Mostly not', 't1'),
     text(70, 48, 'On real locators Claude 5.6 scores 95 of 100 with no instructions, the converter 96. The gap is in rare edge cases.', 'sub'),
     text(22, 207, 'Score on edge cases', 't2', 'middle').replace('<text ', '<text transform="rotate(-90 22 207)" ')]
for s in range(40, 101, 20):
    o.append(f'<line class="grid" x1="70" x2="400" y1="{py(s):.1f}" y2="{py(s):.1f}"/>' + text(62, py(s) + 4, s, 't2', 'end'))
o.append('<line class="axis" x1="70" x2="400" y1="344" y2="344"/><line class="axis" x1="70" x2="70" y1="70" y2="344"/>')
o += [text(x, 364, g, 'name', 'middle') for x, g in zip(X, GENS)]
o += [text(x, 379, d, 't2', 'middle') for x, d in zip(X, DATES)]
o.append(text(231, 398, 'Claude generation and release month', 't2', 'middle'))
o.append(f'<line class="ref" x1="70" x2="400" y1="{py(CONV):.1f}" y2="{py(CONV):.1f}"/>'
         + text(76, py(CONV) - 8, f'<tspan class="name">Converter</tspan> {CONV} · free · first release Oct 2026', 'sub'))
for name, key, pts in LINES:
    o.append(f'<polyline class="l-{key}" fill="none" stroke-width="2" points="' + ' '.join(f'{x},{py(p[0]):.1f}' for x, p in zip(X, pts)) + '"/>')
    for x, (s, *_) in zip(X, pts):
        y = py(s)
        tx, ty = x, y - 24 if key == 'opus' else y + 21
        if key == 'opus' and x == X[-1]: tx, ty = x + 33, y - 3   # clear of the converter line
        if key == 'opus' and x == X[0]: tx, ty = x - 25, y - 7   # clear of its own line
        if key == 'sonnet' and x == X[-1]: tx, ty = x + 31, y + 9   # clear of its own line
        o.append(f'<circle class="dot c-{key}" cx="{x}" cy="{y:.1f}" r="6"/>'
                 + text(tx, ty, s, f'v c-{key}', 'middle'))
o.append(text(560, 66, 'edge cases', 'hd', 'middle') + text(624, 66, 'real', 'hd', 'middle'))
o.append(row(82, 'skip', 'wrong', 'wrong', 'tokens (thinking)', 'min', 'cost', 'hd'))
y = 108
for name, key, pts in LINES:
    o.append(f'<circle class="c-{key}" cx="425" cy="{y - 4}" r="6"/>' + text(437, y, name, 'name'))
    for gen, (_, (real, edge), skip, tok, mins, cost) in zip(GENS, pts):
        y += 22
        o.append(text(437, y, f'{name} {gen}', 'lab') + row(y, skip, edge, real, tok, mins, f'${cost:.2f}', 'lab'))
    y += 34
o.append(text(70, 420, '<tspan font-weight="600">Real</tspan>: 563 locators from real test suites. <tspan font-weight="600">Edge</tspan>: 115 artificial cases built to be hard.', 't2'))
o.append(text(70, 436, '<tspan font-weight="600">Skip</tspan>: skipped though a chain exists. The converter: no such skip, no wrong chain. Tokens: output.', 't2'))
o.append('</svg>')
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'llm-chart-generations.svg'), 'w').write('\n'.join(o) + '\n')
