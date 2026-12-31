#!/usr/bin/env python3
"""Draws ../llm-chart-generations.svg: S (edge cases) by Claude generation against the converter,
with a table of both scores, wrong chains (real and edge), output tokens, time and cost per run.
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
CONV_R = 96.0
# R (real locators) per generation
REAL = {'opus': (93.9, 94.5, 95.4, 95.4), 'sonnet': (89.1, 95.2, 91.6, 95.1)}
X = [108, 190, 272, 354]
def py(s): return 344 - (s - 40) * 274 / 60

def text(x, y, s, cls, anchor='start'): return f'<text class="{cls}" x="{x}" y="{y:.1f}" text-anchor="{anchor}">{s}</text>'
COLS = (552, 588, 636, 686, 734, 784, 828, 876, 922)   # right edges: edge score, skip, wrong; real score, wrong; tokens, thinking, min, cost
def row(y, vals, cls): return ''.join(text(x, y, v, cls, 'end') for x, v in zip(COLS, vals))

o = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 934 446" width="934" height="446" role="img" aria-label="Claude 5.6 almost matches the converter on real locators">',
     '''<style>
  svg { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; }
  .t1 { fill: #0b0b0b; font-size: 16px; font-weight: 600; }
  .t2 { fill: #898781; font-size: 11px; }
  .sub { fill: #52514e; font-size: 12px; }
  .hd { fill: #52514e; font-size: 12px; font-weight: 700; }
  .lab { fill: #52514e; font-size: 13px; font-variant-numeric: tabular-nums; }
  .name { fill: #0b0b0b; font-size: 13px; font-weight: 600; }
  .v { font-size: 13px; font-weight: 600; }
  .grid { stroke: #e1e0d9; } .rule { stroke: #c3c2b7; } .axis { stroke: #c3c2b7; } .ref { stroke: #0b0b0b; stroke-dasharray: 4 4; }
  .c-opus { fill: #2a78d6; } .c-sonnet { fill: #eb6834; } .dot { stroke: #fcfcfb; stroke-width: 2; }
  .l-opus { stroke: #2a78d6; } .l-sonnet { stroke: #eb6834; }
</style>''',
     '<rect width="934" height="446" rx="8" fill="#fcfcfb"/>',
     text(70, 28, 'Claude 5.6 almost matches the converter on real locators', 't1'),
     text(70, 48, 'XPath → iOS class chain, plain request. Chart: edge cases. Real locators: table.', 'sub'),
     text(22, 207, 'Score on edge cases (of 100)', 't2', 'middle').replace('<text ', '<text transform="rotate(-90 22 207)" ')]
for s in range(40, 101, 20):
    o.append(f'<line class="grid" x1="70" x2="400" y1="{py(s):.1f}" y2="{py(s):.1f}"/>' + text(62, py(s) + 4, s, 't2', 'end'))
o.append('<line class="axis" x1="70" x2="400" y1="344" y2="344"/><line class="axis" x1="70" x2="70" y1="70" y2="344"/>')
o += [text(x, 364, g, 'name', 'middle') for x, g in zip(X, GENS)]
o += [text(x, 379, d, 't2', 'middle') for x, d in zip(X, DATES)]
o.append(f'<line class="ref" x1="70" x2="400" y1="{py(CONV):.1f}" y2="{py(CONV):.1f}"/>'
         + text(76, py(CONV) - 8, f'<tspan class="name">Converter</tspan> {CONV} · free · Oct 2026', 'sub'))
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
o.append(text(636, 78, 'Edge cases (115)', 'hd', 'end') + text(734, 78, 'Real (563)', 'hd', 'end') + text(828, 78, 'tokens', 'hd', 'end'))
o.append('<line class="rule" x1="518" x2="636" y1="84" y2="84"/><line class="rule" x1="652" x2="734" y1="84" y2="84"/>')
o.append(row(100, ('score', 'skip', 'wrong', 'score', 'wrong', '', '(thinking)', 'min', 'cost'), 'hd'))
y = 126
o.append(text(437, y, 'Converter', 'name') + row(y, (CONV, 0, 0, CONV_R, 0, '–', '', 'seconds', 'free'), 'lab'))
y += 32
for name, key, pts in LINES:
    for gen, (s, (real, edge), skip, tok, mins, cost), r in zip(GENS, pts, REAL[key]):
        o.append(f'<circle class="c-{key}" cx="425" cy="{y - 4.5}" r="5"/>' + text(437, y, f'{name} {gen}', 'lab')
                 + row(y, (s, skip, edge, r, real, *tok.split(), mins, f'${cost:.2f}'), 'lab'))
        y += 22
    y += 10
b = lambda s: f'<tspan font-weight="600">{s}</tspan>'
o.append(text(70, 402, f'{b("Real")}: locators from real test suites. {b("Edge cases")}: artificial, built to be hard. {b("Skip")}: skipped, though a chain exists. {b("Wrong")}: finds other elements or is invalid.', 't2'))
o.append(text(70, 420, 'One run per model; the same model can differ by 14 points. Effort: 4.6 and 5 low, 5.5 and 5.6 medium.', 't2'))
o.append('</svg>')
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'llm-chart-generations.svg'), 'w').write('\n'.join(o) + '\n')
