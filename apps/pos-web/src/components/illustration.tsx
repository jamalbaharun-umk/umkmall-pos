import { useEffect, useState, type ReactNode } from 'react'
import { actionRowClass } from '../lib/action-row'

/**
 * Design 79: one family of flat illustrations for the states of every screen (loading, empty, error, no signal, no
 * permission, maintenance, success, printer, QRIS). Built here because @umkmall/ui has none (owner-approved exception,
 * like the charts). Colours are the theme's own tokens through the `--il-*` names in `styles/illustration.css`; the
 * motion classes (`il-hop`, `il-spin`, ...) are defined there too, with reduced motion and hidden-page pauses.
 */
export const ILLUSTRATION_KINDS = [
  'shop',
  'sync',
  'box',
  'cart',
  'receipt',
  'people',
  'search',
  'error',
  'offline',
  'lock',
  'maintenance',
  'success',
  'printer',
  'qris',
] as const

export type IllustrationKind = (typeof ILLUSTRATION_KINDS)[number]

const LINE = 'var(--il-line)'
const SOFT = 'var(--il-soft)'
const BRAND = 'var(--il-brand)'
const PANEL = 'var(--il-panel)'
const ACCENT = 'var(--il-accent)'
const OK = 'var(--il-ok)'

const line = { stroke: LINE, strokeWidth: 2.5, strokeLinejoin: 'round' as const }

function Gear({ cx, cy, r, fill, spin }: { cx: number; cy: number; r: number; fill: string; spin: string }) {
  return (
    <g className={spin}>
      <circle cx={cx} cy={cy} r={r} fill={fill} {...line} />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <rect
          key={a}
          x={cx - 3}
          y={cy - r - 5}
          width={6}
          height={9}
          rx={2}
          fill={fill}
          stroke={LINE}
          strokeWidth={2}
          transform={`rotate(${a} ${cx} ${cy})`}
        />
      ))}
      <circle cx={cx} cy={cy} r={r * 0.38} fill={PANEL} stroke={LINE} strokeWidth={2} />
    </g>
  )
}

const NO_SIGNAL = (
  <>
    <g fill="none" stroke={LINE} strokeLinecap="round" strokeWidth={4}>
      <path className="il-fade il-d3" d="M28 52 C46 34 74 34 92 52" />
      <path className="il-fade il-d2" d="M38 64 C50 54 70 54 82 64" />
      <path className="il-fade" d="M48 76 C54 71 66 71 72 76" />
    </g>
    <circle cx={60} cy={88} r={4.5} fill={BRAND} />
    <path d="M30 94 L92 32" stroke={LINE} strokeLinecap="round" strokeWidth={5} />
    <path d="M30 94 L92 32" stroke={ACCENT} strokeLinecap="round" strokeWidth={2} />
  </>
)

const DRAWINGS: Record<IllustrationKind, ReactNode> = {
  // A warung: striped awning, counter, three coins hopping in turn.
  shop: (
    <>
      <path d="M22 42 L34 26 H86 L98 42Z" fill={BRAND} {...line} />
      {[22, 41, 60, 79].map((x, i) => (
        <rect key={x} x={x} y={42} width={19} height={14} fill={i % 2 ? PANEL : BRAND} {...line} />
      ))}
      <rect x={28} y={56} width={64} height={40} rx={3} fill={PANEL} {...line} />
      <rect x={26} y={66} width={68} height={7} rx={2} fill={LINE} />
      <rect x={52} y={78} width={16} height={18} rx={2} fill={SOFT} stroke={LINE} strokeWidth={2} />
      <circle className="il-hop" cx={42} cy={58} r={5.5} fill={ACCENT} stroke={LINE} strokeWidth={2} />
      <circle className="il-hop il-d2" cx={60} cy={58} r={5.5} fill={ACCENT} stroke={LINE} strokeWidth={2} />
      <circle className="il-hop il-d3" cx={78} cy={58} r={5.5} fill={ACCENT} stroke={LINE} strokeWidth={2} />
    </>
  ),
  // Two arrows turning around a coin: sending, waiting for another device.
  sync: (
    <>
      <g className="il-spin">
        <path d="M36 58 A26 26 0 0 1 82 44" fill="none" stroke={BRAND} strokeLinecap="round" strokeWidth={6} />
        <path d="M84 62 A26 26 0 0 1 38 76" fill="none" stroke={LINE} strokeLinecap="round" strokeWidth={6} />
        <path d="M74 32 L86 46 L68 50Z" fill={BRAND} />
        <path d="M46 88 L34 74 L52 70Z" fill={LINE} />
      </g>
      <circle cx={60} cy={60} r={9} fill={ACCENT} {...line} />
    </>
  ),
  // An open box: products, stock, purchases, recipes.
  box: (
    <>
      <g className="il-float">
        <path d="M26 50 L60 38 L94 50 L60 62Z" fill={SOFT} {...line} />
        <path d="M26 50 V84 L60 98 V62Z" fill={BRAND} {...line} />
        <path d="M94 50 V84 L60 98 V62Z" fill={BRAND} fillOpacity={0.72} {...line} />
      </g>
      <path className="il-fade" d="M88 28 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill={ACCENT} stroke={LINE} strokeWidth={1.5} />
    </>
  ),
  // A market basket.
  cart: (
    <g className="il-sway">
      <path d="M38 52 C38 34 82 34 82 52" fill="none" stroke={LINE} strokeLinecap="round" strokeWidth={3} />
      <path d="M28 54 H92 L84 94 H36Z" fill={BRAND} {...line} />
      <path d="M48 60 V88 M60 60 V88 M72 60 V88" opacity={0.7} stroke={PANEL} strokeLinecap="round" strokeWidth={2.5} />
    </g>
  ),
  // A torn-off receipt: sales, history, expenses, cash entries, reports.
  receipt: (
    <>
      <path d="M36 24 H84 V96 L78 91 L72 96 L66 91 L60 96 L54 91 L48 96 L42 91 L36 96Z" fill={PANEL} {...line} />
      <rect className="il-fade" x={44} y={36} width={32} height={5} rx={2.5} fill={BRAND} />
      <rect className="il-fade il-d2" x={44} y={50} width={24} height={5} rx={2.5} fill={BRAND} />
      <rect className="il-fade il-d3" x={44} y={64} width={28} height={5} rx={2.5} fill={BRAND} />
      <rect x={44} y={78} width={16} height={5} rx={2.5} fill={ACCENT} />
    </>
  ),
  // A person shape (no face) with a plus: customers, kasbon, staff.
  people: (
    <>
      <g className="il-float">
        <circle cx={48} cy={48} r={12} fill={BRAND} {...line} />
        <path d="M26 92 C26 70 70 70 70 92Z" fill={BRAND} {...line} />
      </g>
      <circle cx={88} cy={40} r={13} fill={ACCENT} {...line} />
      <path d="M88 33 V47 M81 40 H95" stroke={LINE} strokeLinecap="round" strokeWidth={3} />
    </>
  ),
  // A magnifier with a question mark: a search without a result, a page that is not there.
  search: (
    <g className="il-sway">
      <circle cx={54} cy={54} r={24} fill={PANEL} stroke={LINE} strokeWidth={3} />
      <path d="M72 72 L92 92" stroke={LINE} strokeLinecap="round" strokeWidth={7} />
      <path d="M46 46 C46 38 62 38 62 47 C62 54 54 54 54 61" fill="none" stroke={BRAND} strokeLinecap="round" strokeWidth={4} />
      <circle cx={54} cy={68} r={2.6} fill={BRAND} />
    </g>
  ),
  // A cloud with an exclamation mark, shaken once.
  error: (
    <g className="il-shake">
      <path d="M34 80 C20 80 20 56 38 56 C40 38 70 36 76 54 C96 52 100 80 84 80Z" fill={PANEL} {...line} />
      <path d="M60 48 V64" stroke={BRAND} strokeLinecap="round" strokeWidth={5} />
      <circle cx={60} cy={72} r={3.2} fill={BRAND} />
    </g>
  ),
  offline: NO_SIGNAL,
  lock: (
    <>
      <path d="M44 56 V44 C44 26 76 26 76 44 V56" fill="none" stroke={LINE} strokeLinecap="round" strokeWidth={4} />
      <rect x={34} y={54} width={52} height={40} rx={8} fill={BRAND} {...line} />
      <circle className="il-fade" cx={60} cy={70} r={5} fill={PANEL} />
      <rect x={57.5} y={72} width={5} height={12} rx={2.5} fill={PANEL} />
    </>
  ),
  maintenance: (
    <>
      <Gear cx={50} cy={60} r={16} fill={BRAND} spin="il-spin" />
      <Gear cx={78} cy={76} r={11} fill={ACCENT} spin="il-spin il-fast" />
    </>
  ),
  // A tick drawn once, three coins blinking.
  success: (
    <>
      <circle className="il-pop" cx={60} cy={60} r={32} fill={OK} {...line} />
      <path
        className="il-draw"
        d="M44 61 L55 72 L77 48"
        fill="none"
        stroke={PANEL}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={7}
      />
      <circle className="il-fade" cx={22} cy={34} r={4} fill={ACCENT} stroke={LINE} strokeWidth={1.5} />
      <circle className="il-fade il-d2" cx={100} cy={30} r={4} fill={ACCENT} stroke={LINE} strokeWidth={1.5} />
      <circle className="il-fade il-d3" cx={98} cy={92} r={4} fill={ACCENT} stroke={LINE} strokeWidth={1.5} />
    </>
  ),
  // A receipt printer, paper sliding out.
  printer: (
    <>
      <rect x={42} y={24} width={36} height={26} rx={3} fill={PANEL} {...line} />
      <rect x={26} y={46} width={68} height={34} rx={8} fill={BRAND} {...line} />
      <circle cx={82} cy={58} r={3} fill={ACCENT} />
      <g className="il-slide">
        <rect x={46} y={70} width={28} height={28} rx={2} fill={PANEL} {...line} />
        <path d="M52 80 H68 M52 87 H64" stroke={BRAND} strokeLinecap="round" strokeWidth={3} />
      </g>
    </>
  ),
  // A QR card with a scan line.
  qris: (
    <>
      <rect x={32} y={26} width={56} height={64} rx={6} fill={PANEL} {...line} />
      {[
        [40, 32],
        [56, 32],
        [72, 40],
        [48, 48],
        [64, 56],
        [40, 64],
        [56, 72],
        [72, 72],
        [48, 80],
        [64, 80],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={8} height={8} fill={LINE} />
      ))}
      <rect className="il-scan" x={34} y={32} width={52} height={4} rx={2} fill={BRAND} />
    </>
  ),
}

export type IllustrationSize = 'md' | 'sm'

/** The picture alone: decorative, always shown next to words that say the same thing. */
export function Illustration({
  kind,
  size = 'md',
  still = false,
  className = '',
}: {
  kind: IllustrationKind
  size?: IllustrationSize
  /** No motion at all: a state that is not waiting for anything (the till not opened yet). */
  still?: boolean
  className?: string
}) {
  usePauseWhenHidden()
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
      className={`il il-${size} ${className}`}
      data-illustration={kind}
      data-still={still ? '' : undefined}
    >
      <circle cx={60} cy={62} r={50} fill={SOFT} />
      {DRAWINGS[kind]}
    </svg>
  )
}

/**
 * Illustration, a one-line title, a one-line hint and at most one row of actions: the layout every empty, error,
 * no-signal and no-permission state shares. `live` puts the words in a polite status region (loading, sending).
 */
export function StateView({
  kind,
  title,
  children,
  action,
  size = 'md',
  still,
  live = false,
  className = '',
}: {
  kind: IllustrationKind
  title: ReactNode
  children?: ReactNode
  action?: ReactNode
  size?: IllustrationSize
  still?: boolean
  live?: boolean
  className?: string
}) {
  return (
    <div className={`flex flex-col items-center gap-3 px-4 text-center ${size === 'sm' ? 'py-6' : 'py-12'} ${className}`}>
      <Illustration kind={kind} size={size} still={still} />
      <div className="flex flex-col items-center gap-1" role={live ? 'status' : undefined}>
        <p className={`font-semibold text-default-primary ${size === 'md' ? 'text-lg' : ''}`}>{title}</p>
        {children && <div className="max-w-md text-sm text-default-secondary">{children}</div>}
      </div>
      {action && <div className={actionRowClass({ className: 'sm:w-auto sm:justify-center' })}>{action}</div>}
    </div>
  )
}

/** True once `ms` have passed since mount: the 8-second "still loading" words of design 79. */
export function useTakingLong(ms = SLOW_LOADING_MS) {
  const [long, setLong] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLong(true), ms)
    return () => clearTimeout(t)
  }, [ms])
  return long
}

export const SLOW_LOADING_MS = 8000

let pauseUsers = 0
const syncPause = () => {
  if (document.hidden) document.documentElement.setAttribute('data-motion-paused', '')
  else document.documentElement.removeAttribute('data-motion-paused')
}

/** Every illustration's motion (and the skeleton sweep) stops while the tab or app is not visible. */
export function usePauseWhenHidden() {
  useEffect(() => {
    if (pauseUsers++ === 0) {
      document.addEventListener('visibilitychange', syncPause)
      syncPause()
    }
    return () => {
      if (--pauseUsers === 0) {
        document.removeEventListener('visibilitychange', syncPause)
        document.documentElement.removeAttribute('data-motion-paused')
      }
    }
  }, [])
}

/**
 * The warung and a short line above a page's own skeleton (dashboard, reports, business health: design 79's
 * "Warung + kerangka kartu"). Put it inside the block that carries `role="status"`, so its words are what is read out.
 */
export function LoadingNote({ label }: { label: string }) {
  const long = useTakingLong()
  return (
    <div className="flex items-center gap-3">
      <Illustration kind="shop" size="sm" />
      <div className="min-w-0">
        <p className="font-semibold text-default-primary">{long ? 'Masih memuat' : label}</p>
        <p className="text-sm text-default-secondary">
          {long ? 'Sinyal sedang lemah. Data Anda aman, tunggu sebentar lagi.' : 'Sebentar ya.'}
        </p>
      </div>
    </div>
  )
}
