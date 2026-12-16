// What the live-cover pipeline needs from the outside world. `live.ts` implements it on Forge;
// tests pass an in-memory fake, so the rules (idempotency, loop safety, policy, undo) are tested as written.
import type { Absence, CoverEvent, CoverMap, HandoffNote } from '../../shared/types';

export interface IssueFacts {
  id: string;
  key: string;
  title: string;
  url: string;
  projectKey: string;
  projectName: string;
  components: string[];
  labels: string[];
  assignee: string | null;
  approversField?: string; // JSM «Approvers» field id on this site, when the issue has it
  approvers: string[];
  serviceDesk: boolean;
}

export interface ConfluenceComment {
  id: string;
  pageId: string;
  parentCommentId?: string;
  location: 'footer' | 'inline';
  authorId?: string;
  storage: string;
  url: string;
}

export interface ConfluencePage {
  id: string;
  title: string;
  url: string;
  spaceKey?: string;
  spaceName?: string;
  authorId?: string; // author of the current version
  version: number;
  storage?: string;
  previousStorage?: string; // body of the version before, for «new mentions only»
}

export interface JiraPort {
  issue(issueId: string): Promise<IssueFacts>;
  assignee(issueId: string): Promise<string | null>;
  assign(issueId: string, accountId: string | null, authorizedBy?: string): Promise<void>;
  isWatching(issueId: string, accountId: string): Promise<boolean>;
  addWatcher(issueId: string, accountId: string): Promise<void>;
  removeWatcher(issueId: string, accountId: string): Promise<void>;
  approversField(): Promise<string | undefined>;
  approvers(issueId: string, fieldId: string): Promise<string[]>;
  setApprovers(issueId: string, fieldId: string, accountIds: string[]): Promise<void>;
  postReply(issueId: string, adf: unknown, marker: { absenceId: string; eventId: string }): Promise<string>; // comment id
  deleteComment(issueId: string, commentId: string): Promise<void>;
  getHandoff(issueId: string): Promise<HandoffNote | null>;
  setHandoff(issueId: string, note: HandoffNote | null): Promise<void>;
}

export interface ConfluencePort {
  comment(id: string, location?: 'footer' | 'inline'): Promise<ConfluenceComment>;
  page(id: string, withBodies: boolean): Promise<ConfluencePage>;
  postReply(target: { pageId: string; parentCommentId?: string; location: 'footer' | 'inline' }, storage: string): Promise<string>;
  deleteComment(id: string, location: 'footer' | 'inline'): Promise<void>;
}

export interface Ports {
  now(): number;
  today(): string; // YYYY-MM-DD
  canReadSource?(actor: string, ref: CoverEvent["source"]["ref"]): Promise<boolean>;
  appAccounts(): Promise<string[]>; // Locum's own app user(s): their events are never caught
  absencesToday(): Promise<Absence[]>; // every absence active today (Locum and HR leave)
  coverMap(absenceId: string): Promise<CoverMap | null>;
  userName(accountId: string): Promise<string>;
  claim(key: string): Promise<boolean>; // durable once (FAIL_IF_EXISTS)
  release(key: string): Promise<void>;
  saveEvent(ev: CoverEvent): Promise<void>; // new or updated (same id → same record)
  getEvent(id: string): Promise<CoverEvent | null>;
  jira: JiraPort;
  confluence: ConfluencePort;
}
