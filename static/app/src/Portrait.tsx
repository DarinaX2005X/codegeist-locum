import ben from '@design/people/ben.svg';
import maya from '@design/people/maya.svg';
import anna from '@design/people/anna.svg';
import luc from '@design/people/luc.svg';
const team: Record<string, string> = { ben, maya, anna, luc };
export function Portrait({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  const src = Object.hasOwn(team, id) ? team[id] : null;
  return src ? (
    <img className="portrait" width={size} height={size} src={src} alt="" />
  ) : (
    <span
      className="portrait monogram"
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {name
        .split(' ')
        .slice(0, 2)
        .map((w) => w[0])
        .join('')}
    </span>
  );
}
