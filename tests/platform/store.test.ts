import { describe, expect, it } from 'vitest';
import { hash } from '../../src/backend/platform/store';

describe('store keys', () => {
  it('hash is stable and short', () => {
    expect(hash('avi:jira:mentioned:comment:10042:777:1797188903291')).toBe(hash('avi:jira:mentioned:comment:10042:777:1797188903291'));
    expect(hash('a')).not.toBe(hash('b'));
    expect(hash('x'.repeat(5000)).length).toBeLessThan(20);
  });
});
