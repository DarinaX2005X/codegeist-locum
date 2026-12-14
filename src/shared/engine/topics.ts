// What a person's work is about: components, labels, projects, Confluence spaces and approval roles,
// ranked by how much of their recent work each one holds.

import type { ActivityRole, ItemRef, Topic, TopicRef, WorkItem } from '../types';
import { byString, roleWeight, round, type EngineContext, type RecentItem } from './context';

/** The fields of an item that decide its topic. WorkItem, ActivityItem and RecentItem all fit. */
export interface Topical {
  projectKey?: string;
  spaceKey?: string;
  components: string[];
  labels: string[];
}

export type TopicKind = 'component' | 'label' | 'project' | 'space' | 'approvals' | 'other';

export function topicKind(ref: TopicRef): TopicKind {
  return ref === 'other' ? 'other' : (ref.slice(0, ref.indexOf(':')) as TopicKind);
}

/** The parts of a topic ref: component → [project, name]; label/project/space/approvals → [value]. */
export function topicParts(ref: TopicRef): string[] {
  if (ref === 'other') return [];
  const kind = topicKind(ref);
  const rest = ref.slice(kind.length + 1);
  if (kind === 'component') {
    const i = rest.indexOf(':');
    return [rest.slice(0, i), rest.slice(i + 1)];
  }
  return [rest];
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** «Payments issues», «issues labelled vpn», «pages in IT», «HR requests», for «closed 5 …». */
export function topicNoun(ref: TopicRef, n: number): string {
  const [a, b] = topicParts(ref);
  switch (topicKind(ref)) {
    case 'component':
      return `${b} ${plural(n, 'issue', 'issues')}`;
    case 'label':
      return `${plural(n, 'issue', 'issues')} labelled ${a}`;
    case 'project':
      return `${a} ${plural(n, 'issue', 'issues')}`;
    case 'space':
      return `${plural(n, 'page', 'pages')} in ${a}`;
    case 'approvals':
      return `${a} ${plural(n, 'request', 'requests')}`;
    default:
      return plural(n, 'item', 'items');
  }
}

/** Does a piece of someone's work belong to this topic? (For the person's own share and for a candidate's similar work.) */
export function matchesTopic(item: Topical & { roles?: ActivityRole[] }, ref: TopicRef): boolean {
  const [a, b] = topicParts(ref);
  switch (topicKind(ref)) {
    case 'component':
      return item.projectKey === a && item.components.includes(b);
    case 'label':
      return item.labels.includes(a);
    case 'project':
      return item.projectKey === a;
    case 'space':
      return item.spaceKey === a;
    case 'approvals':
      return item.projectKey === a && (item.roles ?? []).includes('approver');
    default:
      return true;
  }
}

/**
 * Labels that are on nearly everything in their projects are tags, not topics
 * (a project-wide label tells nothing about who knows what).
 */
export function tagLabelsOf(ctx: EngineContext): Set<string> {
  const refsByProject = new Map<string, Set<string>>();
  const labelRefs = new Map<string, Set<string>>();
  const labelProjects = new Map<string, Set<string>>();
  const see = (ref: string, projectKey: string | undefined, labels: string[]) => {
    if (!projectKey) return;
    let refs = refsByProject.get(projectKey);
    if (!refs) refsByProject.set(projectKey, (refs = new Set()));
    refs.add(ref);
    for (const l of labels) {
      let lr = labelRefs.get(l);
      if (!lr) labelRefs.set(l, (lr = new Set()));
      lr.add(ref);
      let lp = labelProjects.get(l);
      if (!lp) labelProjects.set(l, (lp = new Set()));
      lp.add(projectKey);
    }
  };
  for (const a of ctx.bundle.activity) see(a.ref, a.projectKey, a.labels);
  for (const w of ctx.bundle.openWork) see(w.ref, w.projectKey, w.labels);
  const tags = new Set<string>();
  for (const [label, refs] of labelRefs) {
    let total = 0;
    for (const p of labelProjects.get(label) ?? []) total += refsByProject.get(p)?.size ?? 0;
    if (total >= 3 && refs.size / total >= 0.8) tags.add(label);
  }
  return tags;
}

interface SubjectItem extends Topical {
  ref: ItemRef;
  weight: number;
  approver: boolean;
}

/** The subject's recent work plus their open work (what reaches them now counts fully). */
function subjectItems(ctx: EngineContext): SubjectItem[] {
  const id = ctx.subject.accountId;
  const out = new Map<ItemRef, SubjectItem>();
  for (const r of ctx.recent(id)) {
    out.set(r.ref, {
      ref: r.ref,
      projectKey: r.projectKey,
      spaceKey: r.spaceKey,
      components: r.components,
      labels: r.labels,
      weight: round(r.recency * roleWeight(r.role)),
      approver: r.roles.includes('approver'),
    });
  }
  for (const w of ctx.openOf(id)) {
    if (!out.has(w.ref)) {
      out.set(w.ref, {
        ref: w.ref,
        projectKey: w.projectKey,
        spaceKey: w.spaceKey,
        components: w.components,
        labels: w.labels,
        weight: roleWeight('assignee'),
        approver: false,
      });
    }
  }
  // Approvals waiting on the subject anywhere in open work.
  for (const w of ctx.bundle.openWork) {
    if (w.statusCategory === 'done' || !(w.approvers ?? []).includes(id)) continue;
    const prev = out.get(w.ref);
    out.set(w.ref, {
      ref: w.ref,
      projectKey: w.projectKey,
      spaceKey: w.spaceKey,
      components: w.components,
      labels: w.labels,
      weight: Math.max(prev?.weight ?? 0, roleWeight('approver')),
      approver: true,
    });
  }
  return [...out.values()].sort((a, b) => byString(a.ref, b.ref));
}

export const MAX_SPECIFIC_TOPICS = 6;
const MIN_ITEMS_FOR_SPECIFIC = 2;

/** The subject's topics, most of their work first. Shares partition the work: each item counts in one topic. */
export function buildTopics(ctx: EngineContext): Topic[] {
  const items = subjectItems(ctx);
  if (items.length === 0) return [];
  const tags = tagLabelsOf(ctx);

  // Candidate specific topics (component, label), by weight.
  const specific = new Map<TopicRef, { weight: number; count: number }>();
  const bump = (ref: TopicRef, w: number) => {
    const s = specific.get(ref) ?? { weight: 0, count: 0 };
    s.weight += w;
    s.count += 1;
    specific.set(ref, s);
  };
  for (const it of items) {
    if (it.approver) continue;
    if (it.projectKey) for (const c of it.components) bump(`component:${it.projectKey}:${c}`, it.weight);
    for (const l of it.labels) if (!tags.has(l)) bump(`label:${l}`, it.weight);
  }
  const kept = [...specific.entries()]
    .filter(([, s]) => s.count >= MIN_ITEMS_FOR_SPECIFIC)
    .sort((a, b) => b[1].weight - a[1].weight || byString(a[0], b[0]))
    .slice(0, MAX_SPECIFIC_TOPICS)
    .map(([ref]) => ref);
  const keptSet = new Set(kept);
  const rankOf = new Map(kept.map((r, i) => [r, i] as const));

  // Partition: each item goes to its most specific kept topic.
  const buckets = new Map<TopicRef, { weight: number; items: ItemRef[] }>();
  let total = 0;
  for (const it of items) {
    const ref = topicForPartition(it, keptSet, rankOf);
    if (ref === 'other') continue; // no project, no space: the fallback cover takes it
    const b = buckets.get(ref) ?? { weight: 0, items: [] };
    b.weight += it.weight;
    b.items.push(it.ref);
    buckets.set(ref, b);
    total += it.weight;
  }
  if (total === 0) return [];

  const componentProjects = new Set(kept.filter((r) => topicKind(r) === 'component').map((r) => topicParts(r)[0]));
  return [...buckets.entries()]
    .map(([ref, b]) => ({
      ref,
      name: topicName(ref, componentProjects),
      share: round(b.weight / total, 2),
      items: [...b.items].sort(byString),
    }))
    .sort((a, b) => b.share - a.share || byString(a.ref, b.ref));
}

function topicForPartition(it: SubjectItem, kept: Set<TopicRef>, rankOf: Map<TopicRef, number>): TopicRef {
  if (it.approver && it.projectKey) return `approvals:${it.projectKey}`;
  const best = (refs: TopicRef[]) =>
    refs.filter((r) => kept.has(r)).sort((a, b) => (rankOf.get(a) ?? 0) - (rankOf.get(b) ?? 0))[0];
  const comp = it.projectKey ? best(it.components.map((c) => `component:${it.projectKey}:${c}` as TopicRef)) : undefined;
  if (comp) return comp;
  const label = best(it.labels.map((l) => `label:${l}` as TopicRef));
  if (label) return label;
  if (it.spaceKey) return `space:${it.spaceKey}`;
  if (it.projectKey) return `project:${it.projectKey}`;
  return 'other';
}

export function topicName(ref: TopicRef, projectsWithComponents: ReadonlySet<string> = new Set()): string {
  const [a, b] = topicParts(ref);
  switch (topicKind(ref)) {
    case 'component':
      return b;
    case 'label':
      return `${a} label`;
    case 'project':
      return projectsWithComponents.has(a) ? `Other ${a} work` : `${a} work`;
    case 'space':
      return `${a} pages`;
    case 'approvals':
      return `${a} approvals`;
    default:
      return 'Everything else';
  }
}

/**
 * The topic of an arriving item against a person's topics (the live router and the Hand off window use this).
 * Most specific first: approvals (for an approval), component, label, space, project; otherwise 'other'.
 */
export function resolveTopic(
  item: Topical & { approval?: boolean },
  topics: Topic[],
): TopicRef {
  const has = new Map(topics.map((t, i) => [t.ref, i] as const));
  const pick = (refs: TopicRef[]) => refs.filter((r) => has.has(r)).sort((a, b) => (has.get(a) ?? 0) - (has.get(b) ?? 0))[0];
  if (item.approval && item.projectKey && has.has(`approvals:${item.projectKey}`)) return `approvals:${item.projectKey}`;
  const comp = item.projectKey ? pick(item.components.map((c) => `component:${item.projectKey}:${c}` as TopicRef)) : undefined;
  if (comp) return comp;
  const label = pick(item.labels.map((l) => `label:${l}` as TopicRef));
  if (label) return label;
  if (item.spaceKey && has.has(`space:${item.spaceKey}`)) return `space:${item.spaceKey}`;
  if (item.projectKey && has.has(`project:${item.projectKey}`)) return `project:${item.projectKey}`;
  return 'other';
}

/** A WorkItem's topic, treating an item that waits on approvers as an approval. */
export function topicOfWork(item: WorkItem, topics: Topic[], approver?: string): TopicRef {
  const approval = approver !== undefined && (item.approvers ?? []).includes(approver);
  return resolveTopic({ ...item, approval }, topics);
}

/** A candidate's recent items that belong to a topic. The fallback ('other') matches the subject's projects and spaces. */
export function itemsInTopic(recent: RecentItem[], ref: TopicRef, scope?: { projects: Set<string>; spaces: Set<string> }): RecentItem[] {
  if (ref === 'other') {
    if (!scope) return [];
    return recent.filter((r) => (r.projectKey && scope.projects.has(r.projectKey)) || (r.spaceKey && scope.spaces.has(r.spaceKey)));
  }
  return recent.filter((r) => matchesTopic(r, ref));
}
