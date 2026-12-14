// Locum's engine: pure TypeScript shared by the backend, the Custom UI and the agent actions.
// The same input always gives the same output (ties break by accountId); every number in a reason opens its items.
//
//   buildCoverMap(bundle)           Mark out: topic → cover with reasons, split by dates, runners-up, holds, gaps
//   routeItem(map, item, date)      Live cover: where an arriving item goes today
//   decideCover(map, changes)       Mark out picker: apply a person's choice, with the picked person's reasons
//   proposeHandoff(bundle)          Hand off window: one row per open task, keep-with-owner, spread by load
//   rebalance(plan, changes)        Hand off window: live week loads and reasons when a receiver changes
//   rankForItem(bundle, item)       Proof and the agent: everyone ranked for one item, optionally as of a past moment
//   gapsAhead(input) / groupGaps    Board: days in the next four working weeks with no available cover
//   reasonText(evidence)            The one sentence every surface shows
//   whyLost(winner, loser, names)   Why a runner-up was not picked

export { createContext, firstName, DEFAULT_RECENT, type EngineOptions, type EngineContext, type RecentItem } from './context';
export { addDays, dayLabel, rangeLabel, workingDays, nextWorkingDays, isWorkingDay, endOfWorkWeek, daysBetween, dayOf, runsOf } from './dates';
export { weight, pressure, weekLoad, withItems, baselineLoads, loadDuring } from './load';
export { buildTopics, resolveTopic, topicOfWork, topicKind, topicName, topicNoun, matchesTopic, type Topical, type TopicKind } from './topics';
export { coworkTable, WEIGHTS } from './score';
export { buildCoverMap, routeItem, coverOn, decideCover, isHold, HOLD, type CoverMapOptions, type Route } from './cover';
export { proposeHandoff, rebalance, rankForItem, exclusivityOf, loadEvidence, KEEP, HEAVY, type HandoffProposal, type RowChange, type Rebalanced } from './handoff';
export { gapsAhead, groupGaps, type GapDay, type GapRange, type GapInput } from './gaps';
export { reasonText, whyLost, outPhrase, sentence } from './reasons';
