import type { ReactNode } from "react";

/** Hand-drawn style page illustrations in the brand palette (gold, ink, cream). Decorative only. */
const INK = "#141311", GOLD = "#b07f38", BRIGHT = "#d4a55c", CREAM = "#f5efe4", LINE = "#e6dfd2", RED = "#c2410c", GREEN = "#3f7d4e", WHITE = "#ffffff";

const Frame = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 360 260" role="presentation" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="rt-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={INK} /><stop offset=".55" stopColor="#3a2f1c" /><stop offset="1" stopColor={GOLD} /></linearGradient>
    <linearGradient id="rt-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={BRIGHT} /><stop offset="1" stopColor={GOLD} /></linearGradient>
    <filter id="rt-sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#3a2f1c" floodOpacity=".16" /></filter>
  </defs>
  <circle cx="300" cy="44" r="5" fill={BRIGHT} opacity=".5" />
  <circle cx="44" cy="210" r="7" fill={GOLD} opacity=".25" />
  <circle cx="58" cy="52" r="3" fill={GOLD} opacity=".45" />
  {children}
</svg>;

/** A document card with text lines. */
const Doc = ({ x, y, w, h, lines = 5, title = true }: { x: number; y: number; w: number; h: number; lines?: number; title?: boolean }) => <g filter="url(#rt-sh)">
  <rect x={x} y={y} width={w} height={h} rx="10" fill={WHITE} stroke={LINE} />
  {title && <rect x={x + 14} y={y + 16} width={w * 0.45} height="8" rx="4" fill={INK} />}
  {Array.from({ length: lines }, (_, i) => <rect key={i} x={x + 14} y={y + (title ? 36 : 16) + i * 15} width={(w - 28) * (i % 3 === 2 ? 0.6 : 0.92)} height="6" rx="3" fill={LINE} />)}
</g>;

const Check = ({ x, y, r = 13, color = GREEN }: { x: number; y: number; r?: number; color?: string }) => <g>
  <circle cx={x} cy={y} r={r} fill={color} />
  <path d={`M${x - r * 0.42} ${y + 0.5} l${r * 0.3} ${r * 0.32} l${r * 0.58} -${r * 0.66}`} fill="none" stroke={WHITE} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
</g>;

const Person = ({ x, y, s = 1, tone = GOLD }: { x: number; y: number; s?: number; tone?: string }) => <g transform={`translate(${x} ${y}) scale(${s})`}>
  <circle r="30" fill={CREAM} stroke={WHITE} strokeWidth="4" />
  <circle cy="-6" r="10" fill={tone} />
  <path d="M-17 19 a17 15 0 0 1 34 0" fill={tone} />
</g>;

function Audit() {
  return <Frame>
    <Doc x={70} y={50} w={150} h={180} lines={8} />
    <rect x="84" y="130" width="122" height="22" rx="5" fill={RED} opacity=".12" />
    <path d="M90 141 l6 -10 l6 10 z" fill={RED} />
    <Check x={206} y={196} r={11} />
    <g filter="url(#rt-sh)">
      <circle cx="232" cy="118" r="46" fill={WHITE} fillOpacity=".55" stroke="url(#rt-g)" strokeWidth="10" />
      <rect x="262" y="150" width="16" height="58" rx="8" transform="rotate(-42 270 179)" fill="url(#rt-g)" />
    </g>
    <g transform="translate(250 40)" filter="url(#rt-sh)"><rect width="78" height="36" rx="18" fill={INK} /><text x="39" y="23" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="13" fill={BRIGHT}>3 bureaus</text></g>
  </Frame>;
}

function Lawsuit() {
  return <Frame>
    <Doc x={56} y={62} w={136} h={168} lines={7} />
    <rect x="70" y="190" width="70" height="16" rx="4" fill="url(#rt-gold)" />
    <g filter="url(#rt-sh)">
      <rect x="192" y="58" width="120" height="100" rx="14" fill={WHITE} stroke={LINE} />
      <rect x="192" y="58" width="120" height="30" rx="14" fill="url(#rt-g)" />
      <rect x="192" y="76" width="120" height="12" fill="url(#rt-g)" />
      <text x="252" y="79" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="12" fill={WHITE}>RESPOND BY</text>
      <text x="252" y="130" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="38" fill={INK}>20</text>
      <text x="252" y="148" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="10" fill={GOLD}>days (estimate)</text>
    </g>
    <g transform="translate(292 184) rotate(-30)" filter="url(#rt-sh)">
      <rect x="-34" y="-14" width="68" height="28" rx="7" fill="url(#rt-g)" />
      <rect x="-5" y="12" width="10" height="56" rx="5" fill={GOLD} />
    </g>
    <rect x="246" y="238" width="96" height="10" rx="5" fill={INK} opacity=".85" />
  </Frame>;
}

function Billing() {
  return <Frame>
    <g filter="url(#rt-sh)">
      <rect x="120" y="22" width="122" height="222" rx="22" fill={INK} />
      <rect x="128" y="36" width="106" height="194" rx="14" fill={WHITE} />
    </g>
    <rect x="138" y="48" width="56" height="8" rx="4" fill={INK} />
    {[70, 90, 110, 130, 150, 170].map((y, i) => <g key={y}>
      <rect x="138" y={y} width="54" height="6" rx="3" fill={LINE} />
      <rect x={i === 2 ? 198 : 204} y={y} width={i === 2 ? 26 : 20} height="6" rx="3" fill={i === 2 ? RED : LINE} />
    </g>)}
    <path d="M136 120 h92" stroke={RED} strokeWidth="1.5" strokeDasharray="4 3" />
    <path d="M232 104 l9 -15 l9 15 z" fill={RED} />
    <rect x="138" y="196" width="86" height="22" rx="11" fill="url(#rt-gold)" />
    <text x="181" y="211" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="10" fill={WHITE}>13-rule screen</text>
    <g transform="translate(40 92)" filter="url(#rt-sh)">
      <rect width="96" height="62" rx="10" fill="url(#rt-g)" />
      <rect x="10" y="14" width="18" height="13" rx="3" fill={BRIGHT} />
      <rect x="10" y="40" width="50" height="6" rx="3" fill={WHITE} opacity=".7" />
    </g>
    <Check x={276} y={190} r={16} />
  </Frame>;
}

function Disputes() {
  return <Frame>
    <Doc x={44} y={74} w={110} h={140} lines={6} />
    <Doc x={128} y={52} w={110} h={140} lines={6} />
    <g filter="url(#rt-sh)">
      <rect x="196" y="120" width="128" height="86" rx="10" fill={WHITE} stroke={LINE} />
      <path d="M196 126 l64 44 l64 -44" fill="none" stroke={GOLD} strokeWidth="3" strokeLinejoin="round" />
    </g>
    <g transform="translate(286 92)" filter="url(#rt-sh)"><circle r="24" fill="url(#rt-g)" /><text y="5" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="700" fontSize="12" fill={BRIGHT}>30d</text></g>
    <path d="M60 236 C 120 214, 200 248, 300 222" fill="none" stroke={GOLD} strokeWidth="2" strokeDasharray="5 5" />
    <Check x={60} y={236} r={9} />
    <Check x={170} y={232} r={9} />
    <Check x={300} y={222} r={9} color={GOLD} />
  </Frame>;
}

function Repo() {
  return <Frame>
    <g filter="url(#rt-sh)">
      <path d="M58 170 q6 -36 40 -44 l30 -30 q8 -8 22 -8 h70 q14 0 24 10 l30 30 q30 4 34 40 v14 q0 8 -8 8 h-234 q-8 0 -8 -8 z" fill="url(#rt-g)" />
      <path d="M136 104 q6 -6 16 -6 h62 q10 0 18 8 l20 22 h-138 z" fill={CREAM} opacity=".9" />
      <circle cx="112" cy="188" r="22" fill={INK} stroke={CREAM} strokeWidth="5" />
      <circle cx="256" cy="188" r="22" fill={INK} stroke={CREAM} strokeWidth="5" />
      <rect x="276" y="150" width="20" height="8" rx="4" fill={BRIGHT} />
    </g>
    <g transform="translate(232 28)" filter="url(#rt-sh)">
      <rect width="92" height="64" rx="10" fill={WHITE} stroke={LINE} />
      <rect x="12" y="12" width="44" height="7" rx="3.5" fill={INK} />
      <rect x="12" y="28" width="66" height="5" rx="2.5" fill={LINE} />
      <rect x="12" y="40" width="54" height="5" rx="2.5" fill={LINE} />
      <path d="M68 46 l6 -10 l6 10 z" fill={RED} />
    </g>
    <g transform="translate(60 42) rotate(-20)" filter="url(#rt-sh)">
      <circle r="18" fill="none" stroke={GOLD} strokeWidth="7" />
      <rect x="14" y="-4" width="46" height="8" rx="4" fill={GOLD} />
      <rect x="46" y="2" width="6" height="12" rx="2" fill={GOLD} />
    </g>
    <rect x="70" y="226" width="220" height="6" rx="3" fill={LINE} />
  </Frame>;
}

function Services() {
  return <Frame>
    <g filter="url(#rt-sh)"><rect x="110" y="40" width="140" height="180" rx="20" fill="url(#rt-g)" /></g>
    <text x="180" y="96" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="20" fill={WHITE}>Your file</text>
    {[118, 146, 174].map((y) => <g key={y}><Check x={136} y={y} r={8} color={BRIGHT} /><rect x="152" y={y - 3} width="76" height="6" rx="3" fill={WHITE} opacity=".7" /></g>)}
    {[[60, 70], [300, 80], [56, 186], [302, 190]].map(([x, y], i) => <g key={i} filter="url(#rt-sh)">
      <circle cx={x} cy={y} r="28" fill={WHITE} stroke={LINE} />
      <rect x={x - 10} y={y - 12} width="20" height="24" rx="3" fill={i % 2 ? GOLD : INK} />
      <rect x={x - 6} y={y - 5} width="12" height="3" rx="1.5" fill={WHITE} />
      <rect x={x - 6} y={y + 2} width="9" height="3" rx="1.5" fill={WHITE} />
    </g>)}
    <path d="M86 78 L110 96 M274 86 L250 100 M84 182 L110 170 M276 186 L250 172" stroke={GOLD} strokeWidth="2" strokeDasharray="4 4" />
  </Frame>;
}

function About() {
  return <Frame>
    <g filter="url(#rt-sh)">
      <path d="M180 30 l78 30 v58 c0 50 -34 86 -78 104 c-44 -18 -78 -54 -78 -104 v-58 z" fill="url(#rt-g)" />
      <path d="M180 52 l58 22 v44 c0 38 -24 64 -58 80 c-34 -16 -58 -42 -58 -80 v-44 z" fill="none" stroke={BRIGHT} strokeWidth="2" opacity=".7" />
    </g>
    <g transform="translate(180 124)">
      <path d="M-30 -6 h60 M-24 -6 l-10 26 h20 z M24 -6 l10 26 h-20 z" fill={BRIGHT} stroke={BRIGHT} strokeWidth="3" strokeLinejoin="round" />
      <rect x="-2" y="-34" width="4" height="62" rx="2" fill={BRIGHT} />
      <circle cy="-36" r="6" fill={BRIGHT} />
      <rect x="-20" y="28" width="40" height="6" rx="3" fill={BRIGHT} />
    </g>
    <Person x={62} y={92} s={0.9} />
    <Person x={298} y={98} s={0.9} tone={INK} />
    <Person x={78} y={196} s={0.75} tone={INK} />
    <Person x={286} y={200} s={0.75} />
  </Frame>;
}

function Team() {
  return <Frame>
    <circle cx="180" cy="134" r="92" fill="none" stroke={LINE} strokeWidth="2" strokeDasharray="6 6" />
    <g filter="url(#rt-sh)"><circle cx="180" cy="134" r="50" fill="url(#rt-g)" /></g>
    <text x="180" y="130" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="16" fill={WHITE}>Your</text>
    <text x="180" y="150" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="16" fill={BRIGHT}>file</text>
    <g filter="url(#rt-sh)">
      <Person x={180} y={42} s={0.85} />
      <Person x={268} y={134} s={0.85} tone={INK} />
      <Person x={180} y={226} s={0.85} />
      <Person x={92} y={134} s={0.85} tone={INK} />
    </g>
    <Check x={250} y={66} r={10} />
    <Check x={110} y={204} r={10} color={GOLD} />
  </Frame>;
}

const ART = { audit: Audit, lawsuit: Lawsuit, billing: Billing, disputes: Disputes, repo: Repo, services: Services, about: About, team: Team };
export type IllustrationName = keyof typeof ART;

export function Illustration({ name }: { name: IllustrationName }) {
  const Art = ART[name];
  return <Art />;
}
