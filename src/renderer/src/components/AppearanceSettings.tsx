import { useEffect, useState } from 'react'
import type { PrismConfig } from '@shared/types'
import { themeFromColor, type ThemeMode } from '@shared/themeGen'
import { CheckIcon, PuzzleIcon } from './icons'

/** Quick picks for "Your own color". */
const SWATCHES = ['#e53935', '#d81b60', '#8e24aa', '#5e35b1', '#3949ab', '#1e88e5', '#00897b', '#43a047', '#c0ca33', '#fb8c00', '#6d4c41', '#546e7a']

function Swatch({ tokens, label, selected, onClick }: { tokens: Record<string, string>; label: string; selected: boolean; onClick: () => void }) {
  return (
    <button className={`preset${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={onClick}>
      <span className="preset-swatch" style={{ background: tokens['bg'], borderColor: tokens['border'] }}>
        <span className="preset-bar" style={{ background: tokens['titlebar'] }}>
          <span className="preset-tab" style={{ background: tokens['surface'] }} />
        </span>
        <span className="preset-body">
          <span className="preset-line" style={{ background: tokens['surface-3'] }} />
          <span className="preset-dot" style={{ background: tokens['accent'] }} />
        </span>
      </span>
      {label}
    </button>
  )
}

/** Settings → Appearance: presets, your own color in light or dark, and where to go further. */
export function AppearanceSection({ config, go }: { config: PrismConfig; go: (url: string) => void }) {
  const { prism } = window
  const custom = config.customTheme ?? null
  const [color, setColor] = useState(custom?.color ?? '#e53935')
  const [mode, setMode] = useState<ThemeMode>(custom?.mode ?? 'light')
  useEffect(() => {
    if (custom) {
      setColor(custom.color)
      setMode(custom.mode)
    }
  }, [custom?.color, custom?.mode])

  // Applying on every drag of the picker would rewrite theme.json dozens of times a second.
  const [pending, setPending] = useState<{ color: string; mode: ThemeMode } | null>(null)
  useEffect(() => {
    if (!pending) return
    const t = setTimeout(() => void prism.config.setCustomColor(pending.color, pending.mode), 180)
    return () => clearTimeout(t)
  }, [pending])
  const apply = (c: string, m: ThemeMode): void => {
    setColor(c)
    setMode(m)
    setPending({ color: c, mode: m })
  }

  const light = config.presets.filter((p) => !isDark(p.tokens['bg']))
  const dark = config.presets.filter((p) => isDark(p.tokens['bg']))
  const preview = themeFromColor(color, mode)

  return (
    <>
      <section className="set-group">
        <h2>Presets</h2>
        <div className="set-card">
          <div className="set-row stack">
            <span className="preset-heading">Light</span>
            <div className="presets">
              {light.map((p) => (
                <Swatch key={p.name} tokens={p.tokens} label={p.title} selected={!custom && config.theme.preset === p.name} onClick={() => void prism.config.setPreset(p.name)} />
              ))}
            </div>
            <span className="preset-heading">Dark</span>
            <div className="presets">
              {dark.map((p) => (
                <Swatch key={p.name} tokens={p.tokens} label={p.title} selected={!custom && config.theme.preset === p.name} onClick={() => void prism.config.setPreset(p.name)} />
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="set-group">
        <h2>Your own color</h2>
        <p className="set-note">Pick one color. Prism uses it for buttons, links and highlights, and darker and lighter shades of it for the top bar, menus and borders.</p>
        <div className="set-card">
          <div className="set-row custom-color">
            <Swatch tokens={preview} label={custom ? 'In use' : 'Preview'} selected={Boolean(custom)} onClick={() => apply(color, mode)} />
            <div className="custom-color-controls">
              <div className="color-swatches" role="radiogroup" aria-label="Color">
                {SWATCHES.map((c) => (
                  <button key={c} role="radio" aria-checked={color === c} aria-label={c} className="color-swatch" style={{ background: c }} onClick={() => apply(c, mode)}>
                    {color === c && <CheckIcon size={13} />}
                  </button>
                ))}
                <label className="color-swatch picker" aria-label="Any color">
                  <input type="color" value={color} onChange={(e) => apply(e.target.value, mode)} />
                </label>
              </div>
              <div className="row">
                <div className="segmented small" role="radiogroup" aria-label="Light or dark">
                  {(['light', 'dark'] as const).map((m) => (
                    <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => apply(color, m)}>
                      {m === 'light' ? 'Light' : 'Dark'}
                    </button>
                  ))}
                </div>
                <code className="muted small-text">{color}</code>
                {!custom && (
                  <button className="primary small" onClick={() => apply(color, mode)}>
                    Use this color
                  </button>
                )}
                {custom && (
                  <button className="ghost small" onClick={() => void prism.config.setPreset(config.theme.preset)}>
                    Back to {config.presets.find((p) => p.name === config.theme.preset)?.title ?? 'the preset'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="set-group">
        <h2>Go further</h2>
        <div className="set-card">
          <div className="set-row">
            <div className="set-label">
              <span>Fine-tune colors and fonts</span>
              <small>Every color, font, corner and the wallpaper live in theme.json and apply as soon as you save.</small>
            </div>
            <div className="set-control">
              <button className="ghost small" onClick={() => void prism.config.openFile('theme.json')}>Open theme.json</button>
            </div>
          </div>
          <p className="set-tip">
            <PuzzleIcon size={15} />
            <span>
              Tip: <strong>Modules</strong> can change how Prism looks: new themes, fonts, tab styles and wallpapers. Get them in the{' '}
              <button className="link-button" onClick={() => go('prism://store')}>Prism Store</button>, or ask Claude to make one for you.
            </span>
          </p>
        </div>
      </section>
    </>
  )
}

function isDark(bg = '#ffffff'): boolean {
  const m = /^#([0-9a-f]{6})/i.exec(bg)
  if (!m) return false
  const n = parseInt(m[1], 16)
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 110
}
