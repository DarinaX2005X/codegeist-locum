import type { ResolverPayload } from '@shared/types';

type Change = ResolverPayload<'cover.decide'>['changes'][number];

// Preserve the earlier, wider interval when overriding just its first day.
// The server applies choices in order, so later intervals take precedence.
export function mergeChoice(list: Change[], next: Change) {
  return [
    ...list.filter(
      (old) =>
        old.topic !== next.topic ||
        !!(old.from && next.from && old.from < next.from) ||
        !!(old.to && next.to && old.to > next.to),
    ),
    next,
  ];
}
