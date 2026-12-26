import { appInfo, type AppId } from '../shell/registry'
import { Settings, ListChecks, PenLine } from 'lucide-react'

export function Aura({ size = 72 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="-50 -50 100 100" className="aura">
      {Array.from({ length: 30 }, (_, i) => (
        <ellipse
          key={i}
          rx={38 - i * 0.18}
          ry={18 + i * 0.25}
          cx="5"
          cy="0"
          transform={'rotate(' + i * 12 + ')'}
          fill="none"
          stroke={i % 3 === 0 ? '#a1fff2' : i % 3 === 1 ? '#51e7d0' : '#4da8ff'}
          opacity={0.55 + i * 0.011}
          strokeWidth="1.25"
        />
      ))}
      <path fill="currentColor" d="M0-15C2-5 5-2 15 0 5 2 2 5 0 15-2 5-5 2-15 0-5-2-2-5 0-15Z" />
    </svg>
  )
}
export function AppIcon({ id }: { id: AppId | 'launcher' }) {
  const Extra = id === 'launcher' ? Settings : appInfo(id).icon
  return (
    <span aria-hidden="true" className={'app-icon ' + id}>
      {id === 'launcher' ? (
        <svg viewBox="0 0 36 36" width="77%">
          {['#73ecd8', '#74b8ff', '#ae9bf9', '#ffbd7d'].map((color, i) => (
            <rect
              key={i}
              x={(i % 2) * 17 + 2}
              y={Math.floor(i / 2) * 17 + 2}
              width="14"
              height="14"
              rx="4"
              fill={color}
            />
          ))}
        </svg>
      ) : id === 'files' ? (
        <svg viewBox="0 0 48 48" width="100%">
          <path fill="#97ddff" d="M3 13q0-4 4-4h10l4 4h20q4 0 4 4v18q0 4-4 4H7q-4 0-4-4z" />
          <rect x="6" y="16" width="36" height="16" rx="2" fill="white" />
          <path fill="url(#blue)" d="M2 23q0-4 4-4h36q4 0 4 4l-2 14q0 4-4 4H8q-4 0-4-4z" />
          <defs>
            <linearGradient id="blue" x2="0" y2="1">
              <stop stopColor="#60c7ff" />
              <stop offset="1" stopColor="#2876ed" />
            </linearGradient>
          </defs>
        </svg>
      ) : id === 'assistant' ? (
        <Aura size={38} />
      ) : id === 'notes' ? (
        <PenLine />
      ) : id === 'tasks' ? (
        <ListChecks />
      ) : id === 'settings' ? (
        <Settings />
      ) : (
        <Extra />
      )}
    </span>
  )
}
export function Wallpaper() {
  return (
    <svg aria-hidden="true" className="wallpaper" viewBox="0 0 1440 900" preserveAspectRatio="none">
      <defs>
        <linearGradient id="sea" x1="0" y1=".3" x2=".8" y2="1">
          <stop stopColor="#081422" />
          <stop offset=".52" stopColor="#0b2542" />
          <stop offset="1" stopColor="#07101e" />
        </linearGradient>
        <linearGradient id="tide" x1="0" y1="0" x2=".62" y2=".58">
          <stop stopColor="#0987a0" stopOpacity=".52" />
          <stop offset=".37" stopColor="#18528a" stopOpacity=".22" />
          <stop offset="1" stopColor="#00173b" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ray">
          <stop stopColor="#207fe1" />
          <stop offset=".36" stopColor="#60ffe7" />
          <stop offset=".74" stopColor="#167ac6" />
          <stop offset="1" stopColor="#00efd6" />
        </linearGradient>
        <radialGradient id="pool">
          <stop stopColor="#1c8aa9" stopOpacity=".45" />
          <stop offset="1" stopColor="#074366" stopOpacity="0" />
        </radialGradient>
        <filter id="soft">
          <feGaussianBlur stdDeviation="28" />
        </filter>
        <filter id="mist">
          <feTurbulence type="fractalNoise" baseFrequency=".74" numOctaves="3" stitchTiles="stitch" />
        </filter>
      </defs>
      <rect width="1440" height="900" fill="url(#sea)" />
      <ellipse cx="1400" cy="185" rx="655" ry="405" fill="url(#pool)" />
      <ellipse cx="272" cy="698" rx="690" ry="360" fill="url(#pool)" />
      <path d="M-100 310 C320 1240 1140 540 1520 -80V980H-100Z" fill="url(#tide)" />
      <path
        d="M-70 730 Q380 1010 1020 460 T1570 -120"
        stroke="url(#ray)"
        strokeWidth="65"
        filter="url(#soft)"
        fill="none"
        opacity=".3"
      />
      {Array.from({ length: 72 }, (_, i) => (
        <path
          key={i}
          d={`M-100 ${440 + i * 5} C250 ${910 + i * 2} ${840 + i * 4} ${1130 - i * 9} 1540 ${-260 + i * 9}`}
          stroke="url(#ray)"
          strokeOpacity={0.025 + 0.12 * Math.pow(Math.sin(i * 0.054), 6)}
          fill="none"
          strokeWidth="1.4"
        />
      ))}
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          d={`M-80 ${860 - i * 5} C270 ${580 + i * 6} 1140 ${1050 - i * 5} 1520 ${260 + i * 8}`}
          fill="none"
          stroke="url(#ray)"
          strokeOpacity={0.15 - i * 0.004}
        />
      ))}
      <rect width="100%" height="100%" opacity=".042" filter="url(#mist)" />
    </svg>
  )
}
