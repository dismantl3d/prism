import { useId } from 'react'

export const SPECTRUM = ['#ff5f6d', '#ffa64d', '#ffe156', '#4fd18b', '#4aa8ff', '#9b7bff']

/**
 * Prism's mark: a faceted pyramid of light. Keep in sync with build/icon.svg
 * (regenerate the PNG with `npx electron scripts/make-icon.cjs`).
 */
export function PrismLogo({ size = 24, framed = true }: { size?: number; framed?: boolean }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#262a63" />
          <stop offset="1" stopColor="#3b1d5e" />
        </linearGradient>
        <linearGradient id={`${id}spec`} x1="0.1" y1="0.9" x2="0.9" y2="0.1">
          {SPECTRUM.map((c, i) => (
            <stop key={c} offset={i / (SPECTRUM.length - 1)} stopColor={c} />
          ))}
        </linearGradient>
      </defs>
      {framed && <rect width="512" height="512" rx="116" fill={`url(#${id}bg)`} />}
      <path
        d="M256 104 L414 380 L98 380 Z"
        fill={`url(#${id}spec)`}
        stroke={`url(#${id}spec)`}
        strokeWidth="44"
        strokeLinejoin="round"
      />
      <path d="M256 104 L256 380 L98 380 Z" fill="#ffffff" fillOpacity="0.22" />
      <path d="M256 104 L322 380 L256 380 Z" fill="#ffffff" fillOpacity="0.12" />
      <path d="M256 118 L256 372" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="6" strokeLinecap="round" />
    </svg>
  )
}
