import ben from '@design/people/ben.svg';
import maya from '@design/people/maya.svg';
import anna from '@design/people/anna.svg';
import luc from '@design/people/luc.svg';
const team: Record<string, string> = { ben, maya, anna, luc };
export function Portrait({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  const src = Object.hasOwn(team, id) ? team[id] : null;
  const tones = ['#bde8dd', '#cbcef2', '#f5da9e', '#ffc5a2', '#d8e9a8'];
  const index = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % tones.length, 0);
  return src ? (
    <img className="portrait" width={size} height={size} src={src} alt="" />
  ) : (
    <span
      className="portrait monogram"
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.38, backgroundColor: tones[index] }}
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')}
    </span>
  );
}
