// Arriving item → topic → cover, from the accepted cover map. The rule is the engine's (`routeItem` in
// src/shared/engine): one implementation shared with Mark out, the board and the agent. This file only adapts
// the live path's item shape to it.
import type { CoverAssignment, CoverMap, TopicRef } from '../../shared/types';
import { routeItem } from '../../shared/engine';

export interface ItemTopics {
  projectKey?: string;
  components: string[];
  labels: string[];
  spaceKey?: string;
  approvalProject?: string; // set for a JSM approval: the topic is `approvals:<projectKey>` when the map has it
}

export interface Resolved {
  topic: TopicRef;
  topicName: string;
  cover: string | null; // null: held for the owner or a gap on this date
  held: boolean; // the cover map deliberately keeps this topic with the owner
  helper: string | null; // for a hold or a gap: who can help if it can't wait
  assignment?: CoverAssignment;
}

/** The item's most specific topic, before the map is read (for a catch that has no map yet). */
export function topicsOf(item: ItemTopics): TopicRef[] {
  if (item.approvalProject) return [`approvals:${item.approvalProject}`];
  const out: TopicRef[] = [];
  if (item.projectKey) for (const c of item.components) out.push(`component:${item.projectKey}:${c}`);
  for (const l of item.labels) out.push(`label:${l}`);
  if (item.spaceKey) out.push(`space:${item.spaceKey}`);
  if (item.projectKey) out.push(`project:${item.projectKey}`);
  return out;
}

export function resolveCover(map: CoverMap, item: ItemTopics, date: string): Resolved {
  const r = routeItem(
    map,
    item.approvalProject
      ? { projectKey: item.approvalProject, components: item.components, labels: item.labels, approval: true }
      : { projectKey: item.projectKey, spaceKey: item.spaceKey, components: item.components, labels: item.labels },
    date,
  );
  return { topic: r.topic, topicName: r.topicName, cover: r.cover, held: r.held, helper: r.helper, assignment: r.assignment };
}
