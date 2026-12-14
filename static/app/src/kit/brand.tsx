// The Locum mark and wordmark, drawn inline from design/brand so the ink follows the theme
// and the slip keeps the accent. Paths are read from the brand files at build time, never retyped.
import logoRaw from '@design/brand/locum-logo.svg?raw';
import markRaw from '@design/brand/locum-mark.svg?raw';
import iconUrl from '@design/brand/locum-icon.svg';
import markUrl from '@design/brand/locum-mark.svg';

/** The app icon (the slip on the board): the avatar of the app user that posts replies. */
export const appIconUrl: string = iconUrl;
/** The mark as an image, for places that cannot take inline SVG. */
export const markImageUrl: string = markUrl;

interface Parsed {
  viewBox: string;
  width: number;
  height: number;
  paths: { d: string; fill: string; rule?: 'evenodd'; transform?: string }[];
}

const PRINT = '#BF451F';

function parse(raw: string): Parsed {
  const attr = (s: string, name: string) => s.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  const root = raw.match(/<svg([^>]*)>/)![1];
  const paths = [...raw.matchAll(/<path([^>]*)\/>/g)].map((m) => ({
    d: attr(m[1], 'd')!,
    fill: (attr(m[1], 'fill') ?? '#291F1B').toUpperCase(),
    rule: attr(m[1], 'fill-rule') as 'evenodd' | undefined,
    transform: attr(m[1], 'transform'),
  }));
  return { viewBox: attr(root, 'viewBox')!, width: Number(attr(root, 'width')), height: Number(attr(root, 'height')), paths };
}

const LOGO = parse(logoRaw);
const MARK = parse(markRaw);

function Drawn({ art, height, mono, className }: { art: Parsed; height?: number; mono?: boolean; className?: string }) {
  return (
    <svg
      className={className}
      viewBox={art.viewBox}
      width={height ? undefined : art.width}
      height={height ? undefined : art.height}
      style={height ? { height, width: 'auto', display: 'block' } : undefined}
      role="img"
      aria-label="Locum"
    >
      {art.paths.map((p, i) => (
        <path key={i} d={p.d} fillRule={p.rule} transform={p.transform} fill={p.fill === PRINT && !mono ? 'var(--color-accent)' : 'currentColor'} />
      ))}
    </svg>
  );
}

/** Slip-L + «ocum». Ink in currentColor, the slip in the accent; mono for one-colour use. */
export function Logo({ height, mono, className }: { height?: number; mono?: boolean; className?: string }) {
  return <Drawn art={LOGO} height={height} mono={mono} className={className} />;
}

/** The torn slip with the L cut out. */
export function Mark({ height, mono, className }: { height?: number; mono?: boolean; className?: string }) {
  return <Drawn art={MARK} height={height} mono={mono} className={className} />;
}
