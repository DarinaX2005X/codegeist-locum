import type { CoverPolicy } from '../../shared/types';

/** «Reply and pass it on»: assignments move to the cover, mentions add the cover as a watcher, approvals add the deputy. */
export const DEFAULT_POLICY: CoverPolicy = {
  mode: 'reply-and-pass',
  pass: { assignment: 'assign', mention: 'watch', approval: 'add-approver' },
  replyOncePerThread: true,
};
