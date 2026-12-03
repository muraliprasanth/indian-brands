"""Check the colour-pass pairs in style.css meet WCAG AA in light and dark.
Run: python3 -I scripts/contrast_colour.py   (exit 1 if any pair fails)
color-mix(in srgb, A p%, B) is a plain mix of the gamma-encoded channels, as browsers do."""
import sys
HUES = {'amber': '#e09a12', 'coral': '#e2583e', 'teal': '#149c82', 'rose': '#d6407f',
        'indigo': '#5866e0', 'sky': '#1f8fc6', 'violet': '#8a55d4', 'lime': '#5f9a1c'}
THEMES = {
    'light': dict(bg='#f1f5f0', surface='#fcfdfb', ink='#1b2620', ink2='#3f4e46', accent='#2c6a5d',
                  i='#2e7a49', f='#a5452a', w='#2d6c8c', saffron='#c2410c', green='#15803d'),
    'dark': dict(bg='#0f1614', surface='#17201d', ink='#e8f0eb', ink2='#a8b9b0', accent='#8fd0bd',
                 i='#7ecf99', f='#eb9a7c', w='#86c2df', saffron='#fdba74', green='#86efac'),
}
def rgb(h): return [int(h[i:i + 2], 16) for i in (1, 3, 5)]
def mix(a, p, b):
    A, B = rgb(a), rgb(b)
    return '#%02x%02x%02x' % tuple(round(x * p + y * (1 - p)) for x, y in zip(A, B))
def lum(h):
    c = [v / 255 for v in rgb(h)]
    c = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)
fails = 0; worst = {}
def check(theme, name, fg, bg, need):
    global fails
    r = ratio(fg, bg)
    key = (theme, name.split(':')[0])
    if key not in worst or r < worst[key][0]: worst[key] = (r, name, need)
    if r < need: fails += 1; print('FAIL %-5s %-28s %s on %s = %.2f (need %.1f)' % (theme, name, fg, bg, r, need))
for t, T in THEMES.items():
    for n, m in HUES.items():
        top = mix(m, .16, T['surface'])
        check(t, 'moment title:' + n, mix(m, .42, T['ink']), top, 4.5)
        check(t, 'moment subtitle:' + n, T['ink2'], top, 4.5)
        check(t, 'moment icon:' + n, mix(m, .55, T['ink']), mix(m, .26, T['surface']), 3.0)
        g = mix(m, .10, T['surface'])
        check(t, 'group title:' + n, mix(m, .42, T['ink']), g, 4.5)
    for n in ('accent', 'i', 'f', 'w'):
        m = T[n]; bg = mix(m, .13, T['surface'])
        check(t, 'stat number:' + n, mix(m, .45, T['ink']), bg, 3.0)   # 26px+ text
        check(t, 'stat label:' + n, T['ink'], bg, 4.5)
    say = mix(HUES['amber'], .14, T['surface'])
    check(t, 'say title', mix(HUES['coral'], .40, T['ink']), say, 4.5)
    check(t, 'say text', T['ink'], say, 4.5)
    check(t, 'kicker', T['saffron'], T['bg'], 4.5)
    check(t, 'headline gradient:saffron', T['saffron'], T['bg'], 3.0)
    check(t, 'headline gradient:green', T['green'], T['bg'], 3.0)
for (t, kind), (r, name, need) in sorted(worst.items()):
    print('%-5s %-20s worst %.2f (need %.1f) %s' % (t, kind, r, need, name))
print('FAILED %d' % fails if fails else 'OK: every colour-pass pair meets AA')
sys.exit(1 if fails else 0)
