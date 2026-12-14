// A time budget for parallel reads. Nothing here fails silently: every source that is late or broken
// leaves a readable line in `notes`, and its caller gets the fallback value.
import { log } from '../platform/log';

export class Budget {
  readonly started = Date.now();
  readonly notes: string[] = [];
  readonly failed = new Set<string>();

  constructor(readonly totalMs: number) {}

  left(): number {
    return Math.max(0, this.totalMs - (Date.now() - this.started));
  }

  elapsed(): number {
    return Date.now() - this.started;
  }

  note(line: string): void {
    if (!this.notes.includes(line)) this.notes.push(line);
  }

  /**
   * Runs one read. `label` is the product wording of what is being read («Jira work of Alana Grant»);
   * a late or failed read adds a note and returns `fallback`. `shareOfLeft` caps this one read to a share of what is left.
   */
  async run<T>(label: string, fn: () => Promise<T>, fallback: T, shareOfLeft = 1): Promise<T> {
    const allowed = Math.max(0, Math.floor(this.left() * shareOfLeft));
    if (allowed < 200) {
      this.failed.add(label);
      this.note(`${label} was skipped: the time budget of ${Math.round(this.totalMs / 1000)} s ran out.`);
      return fallback;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<symbol>((resolve) => {
      timer = setTimeout(() => resolve(LATE), allowed);
    });
    try {
      const got = await Promise.race([fn(), late]);
      if (got === LATE) {
        this.failed.add(label);
        this.note(`${label} did not answer in time and was left out.`);
        return fallback;
      }
      return got as T;
    } catch (e) {
      this.failed.add(label);
      const code = (e as any)?.code;
      log.warn('signals.read-failed', { label, error: String((e as any)?.message || e).slice(0, 300), code });
      this.note(`${label} could not be read${code === 'permission' ? ' (no permission)' : ''} and was left out.`);
      return fallback;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

const LATE = Symbol('late');
