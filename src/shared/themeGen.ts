// Builds a whole theme from one color: the accent is that color, and the rest (top bar,
// surfaces, borders, soft highlights) are shades of it, light or dark.

export type ThemeMode = 'light' | 'dark'

/** The tokens a generated theme sets. Picking a preset again removes them. */
export const GENERATED_KEYS = [
  'bg', 'app-bg', 'titlebar', 'titlebar-symbol', 'titlebar-text', 'surface', 'surface-2', 'surface-3', 'text', 'text-muted',
  'border', 'accent', 'accent-text', 'accent-soft', 'wallpaper', 'home-text', 'link', 'shadow', 'blur'
] as const

function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  const n = m ? parseInt(m[1], 16) : 0x4f6bed
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l * 100]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, s * 100, l * 100]
}

export function hsl(h: number, s: number, l: number): string {
  s = Math.max(0, Math.min(100, s)) / 100
  l = Math.max(0, Math.min(100, l)) / 100
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')
}

/** Relative luminance (WCAG). */
function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const x = v / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** Moves a color's lightness until it reads against `on` (at least `min`:1). */
function readable(h: number, s: number, l: number, on: string, min: number, darker: boolean): string {
  let c = hsl(h, s, l)
  for (let i = 0; i < 40 && contrast(c, on) < min; i++) {
    l += darker ? -2 : 2
    c = hsl(h, s, l)
  }
  return c
}

export function themeFromColor(color: string, mode: ThemeMode): Record<string, string> {
  const [h, s0, l0] = hexToHsl(color)
  const s = Math.max(s0, 8)
  if (mode === 'light') {
    const bg = hsl(h, Math.min(s, 30), 99)
    const accent = readable(h, s, Math.min(l0, 55), bg, 4.5, true)
    // The top bar: a deep shade of the color, so the tabs stand out against it.
    const titlebar = hsl(h, Math.min(s, 65), 24)
    return {
      bg,
      'app-bg': bg,
      titlebar,
      'titlebar-symbol': '#ffffff',
      'titlebar-text': hsl(h, Math.min(s, 30), 94),
      surface: '#ffffff',
      'surface-2': hsl(h, Math.min(s, 40), 95),
      'surface-3': hsl(h, Math.min(s, 35), 89),
      text: hsl(h, Math.min(s, 20), 12),
      'text-muted': hsl(h, Math.min(s, 12), 38),
      border: hsl(h, Math.min(s, 25), 86),
      accent,
      'accent-text': contrast(accent, '#ffffff') >= 4.5 ? '#ffffff' : '#111111',
      'accent-soft': hsl(h, Math.min(s, 80), 94),
      wallpaper: bg,
      'home-text': hsl(h, Math.min(s, 20), 12),
      link: readable(h, Math.min(s + 10, 90), 40, '#ffffff', 4.5, true),
      shadow: '0 8px 30px rgba(20, 20, 40, 0.10)',
      blur: '0px'
    }
  }
  const bg = hsl(h, Math.min(s, 30), 8)
  const surface = hsl(h, Math.min(s, 25), 12)
  const accent = readable(h, Math.min(s, 85), Math.max(l0, 62), surface, 4.5, false)
  return {
    bg,
    'app-bg': bg,
    titlebar: hsl(h, Math.min(s, 35), 5),
    'titlebar-symbol': hsl(h, 10, 92),
    'titlebar-text': hsl(h, 12, 88),
    surface,
    'surface-2': hsl(h, Math.min(s, 22), 17),
    'surface-3': hsl(h, Math.min(s, 20), 23),
    text: hsl(h, 10, 93),
    'text-muted': hsl(h, 10, 66),
    border: hsl(h, Math.min(s, 18), 21),
    accent,
    'accent-text': contrast(accent, '#000000') >= 6 ? hsl(h, 30, 8) : '#ffffff',
    'accent-soft': `${hsl(h, Math.min(s, 70), 45)}33`,
    wallpaper: bg,
    'home-text': hsl(h, 10, 93),
    link: readable(h, Math.min(s, 80), 72, surface, 4.5, false),
    shadow: '0 10px 40px rgba(0, 0, 0, 0.45)',
    blur: '0px'
  }
}
