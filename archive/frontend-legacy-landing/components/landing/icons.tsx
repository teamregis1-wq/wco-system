/** Line icons shared by the landing page sections (24 × 24, stroke = currentColor). */

const PATHS: Record<string, React.ReactNode> = {
  trend: (<><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></>),
  pin: (<><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0z" /><circle cx="12" cy="10" r="3" /></>),
  route: (<><circle cx="6" cy="19" r="2" /><circle cx="18" cy="5" r="2" /><path d="M8 19h7a4 4 0 0 0 0-8H9a4 4 0 0 1 0-8h7" /></>),
  building: (<><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /></>),
  chart: (<><path d="M3 3v18h18" /><path d="M8 16v-5" /><path d="M13 16V8" /><path d="M18 16v-8" /></>),
  shield: (<><path d="M12 3l8 3v6c0 4.5-3.4 7.8-8 9-4.6-1.2-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></>),
  flame: (<path d="M12 3c1 3.5 5 5.6 5 10a5 5 0 0 1-10 0c0-2.3 1.2-3.7 2.4-4.7.2 1.7 1 2.7 2.1 3.1.4-3-1-5.4.5-8.4z" />),
  food: (<><path d="M6 3v6a2 2 0 0 0 4 0V3" /><path d="M8 11v10" /><path d="M17 21V3c-2 1-3.5 3.6-3.5 7v3H17" /></>),
  truck: (<><path d="M2 7h12v9H2z" /><path d="M14 10h4.5L22 13.5V16h-8z" /><circle cx="6.5" cy="17.5" r="1.8" /><circle cx="17.5" cy="17.5" r="1.8" /></>),
  drop: (<path d="M12 3s6.5 7.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10.2 12 3 12 3z" />),
  edit: (<><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></>),
  map: (<><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" /><path d="M9 4v14" /><path d="M15 6v14" /></>),
  play: (<path d="M7 5l12 7-12 7V5z" />),
  pause: (<><path d="M8 5v14" /><path d="M16 5v14" /></>),
  replay: (<><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4.5h4.5" /></>),
  check: (<path d="M5 12.5l4.5 4.5L19 7" />),
  arrow: (<><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></>),
};

export function LpIcon({ name, size = 22, stroke = 1.9 }: { name: string; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
