import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallContext } from '../../src/backend/platform';

const fake = vi.hoisted(() => ({
  caller: 'alex', accountType: 'atlassian', blocked: false,
  records: new Map<string, unknown>(), reads: [] as string[],
  request: vi.fn(), write: vi.fn(), send: vi.fn(),
}));
vi.mock('@forge/events', () => ({ Queue: class { push = fake.send; } }));
vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: (v: string) => v },
  kvs: {
    get: async (key: string) => { fake.reads.push(key); return structuredClone(fake.records.get(key)); },
    set: fake.write,
    query: () => ({
      where: (_: string, prefix: string) => ({
        limit: () => ({
          getMany: async () => ({
            results: [...fake.records].filter(([key]) => key.startsWith(prefix)).map(([key,value]) => ({key,value})),
          }),
        }),
      }),
    }),
  },
}));
vi.mock('@forge/api', () => ({
  assumeTrustedRoute: (path: string) => path,
  default: {
    asUser: (actor?: string) => ({requestJira:(path: string, options: {method:string}) => fake.request(actor, path, options.method)}),
    asApp: () => { throw new Error('Unexpected asApp request'); },
  },
}));

import { actionWhoCovers, actionReturnBrief, onCheck } from '../../src/backend';
import { getResolver, registeredNames, getJob } from '../../src/backend/platform';
import { indexKey, today } from '../../src/backend/absence/store';

const ctx = { accountId:'alex', cloudId:'site1' };
const other = { accountId:'bob', cloudId:'site1' };
const preview = (key: string, viewer: CallContext = ctx) => getResolver('issue.preview')!({key}, viewer);
const spoof = { accountId:'bob', actor:'bob', person:'bob', absenceId:'abs_bob', context:other };
const ok = (body: unknown, status = 200) => ({status, ok:status === 200, text:async () => JSON.stringify(body)});

beforeEach(() => {
  fake.records.clear(); fake.reads.length = 0; vi.clearAllMocks();
  fake.caller = ctx.accountId; fake.accountType = 'atlassian'; fake.blocked = false;
  for (const who of [ctx,other]) {
    const { accountId } = who;
    const id = 'abs_' + accountId;
    const a = {id, accountId, createdBy:accountId, from:today(), to:today(), status:'active', coverMapVersion:2, policy:{mode:'reply-only'}};
    fake.records.set(indexKey(who), [a]);
    fake.records.set('absence:' + id, a);
    fake.records.set('covermap:' + id, {
      absenceId:id, version:2,
      people:[{accountId:'cover', displayName:accountId === 'alex' ? 'Dee' : 'Private name'}],
      assignments:[{from:today(), to:today(), topicName:'Payroll', cover:'cover', text:'Handled two invoices'},
        {from:today(), to:today(), topicName:'Reports', cover:null, text:''}],
      fallback:null,
    });
    fake.records.set('cev:' + id + ':first', {
      id:'ev-' + id, absenceId:id, absent:accountId, receivedAt:today()+'T00:00:00Z', actions:[], trigger:'mentioned-issue',
      source:{ref:'jira:issue:42',threadRef:'jira:issue:42'},
    });
  }
  fake.request.mockImplementation(async (actor: string | undefined, path: string, method: string) => {
    if (method !== 'GET') throw new Error('Read actions should not modify Jira');
    if (path.endsWith('/myself')) return ok({accountId:actor ?? fake.caller, accountType:fake.accountType});
    if (fake.blocked) return ok({message:'Private'},403);
    if (path.endsWith('/properties/locum.handoff')) return ok({value:{until:today(),to:'dee'}});
    if (/\/issue\/(42|PAY-123)\?/.test(path)) return ok({
      id:'42', key:'PAY-123', fields:{
        summary:'Invoice correction', description:'A private note', assignee:{displayName:'Dee',accountId:'dee'},
        project:{key:'PAY',id:'9'}, labels:['q4',null], components:[{name:'Billing'},{}],
        status:{name:'In review',statusCategory:{key:'indeterminate'}},
      },
    });
    throw new Error('Unexpected read');
  });
});

describe('the two read-only Rovo and MCP actions', () => {
  it('binds both actions to the Forge user independently of supplied identities', async () => {
    const cover = await actionWhoCovers({...spoof,topic:'pay'},ctx);
    expect(cover).toMatchObject({topics:[{topic:'Payroll',cover:'Dee'}]});
    const brief = await actionReturnBrief(spoof,ctx);
    expect(brief).toMatchObject({arrivals:1,issues:1,rows:[{issue:'PAY-123',title:'Invoice correction'}]});
    expect(fake.reads).not.toContain(indexKey(other));
    expect(fake.reads.some(k => k.includes('abs_bob'))).toBe(false);
    expect(fake.request.mock.calls.every(([actor,,method]) => actor === undefined && method === 'GET')).toBe(true);
    expect(fake.write).not.toHaveBeenCalled();
    expect(fake.send).not.toHaveBeenCalled();
    expect(JSON.stringify(brief)).not.toMatch(/private note|accountId|targets|version/i);
  });

  it('uses only the Forge principal when MCP has no interactive Jira session', async () => {
    fake.request.mockRejectedValueOnce(new Error('Authentication Required'));
    const result = await actionWhoCovers({ ...spoof, topic: 'pay' }, { principal: { accountId: 'alex' } });
    expect(result).toMatchObject({ topics: [{ topic: 'Payroll', cover: 'Dee' }] });
    expect(fake.request.mock.calls.map(([actor]) => actor)).toEqual([undefined, 'alex']);
    fake.request.mockRejectedValueOnce(new Error('Authentication Required'));
    expect(await actionReturnBrief(spoof, ctx)).toMatchObject({ issues: 1 });
    expect(fake.request.mock.calls.slice(3).every(([actor,,verb]) => actor === 'alex' && verb === 'GET')).toBe(true);
    expect(fake.reads).not.toContain(indexKey(other));
    expect(fake.write).not.toHaveBeenCalled();
    expect(fake.send).not.toHaveBeenCalled();
  });

  it('never substitutes a tool input, mixed identity or a different principal', async () => {
    fake.request.mockRejectedValueOnce(new Error('Authentication Required'));
    await expect(actionWhoCovers(spoof, {})).resolves.toMatchObject({ status: 'error' });
    await expect(actionReturnBrief(spoof, { ...ctx, principal: other })).resolves.toMatchObject({ status: 'error' });
    await expect(actionWhoCovers(spoof, { principal: { accountId: 'app' } })).resolves.toMatchObject({ status: 'error' });
    expect(fake.request).toHaveBeenCalledTimes(1);
    expect(fake.reads).toHaveLength(0);
  });

  it('does not retry a permission denial or trust a mismatched Jira response', async () => {
    fake.request.mockResolvedValueOnce(ok({}, 403));
    await expect(actionWhoCovers(spoof, ctx)).resolves.toMatchObject({ status: 'error' });
    expect(fake.request).toHaveBeenCalledTimes(1);
    fake.request.mockRejectedValueOnce(new Error('Authentication Required'))
      .mockResolvedValueOnce(ok({ accountId: 'bob', accountType: 'atlassian' }));
    await expect(actionWhoCovers(spoof, ctx)).resolves.toMatchObject({ status: 'error' });
    expect(fake.reads).toHaveLength(0);
  });

  it('rejects mismatched Forge identities, app users and invalid dates before reading storage', async () => {
    await expect(actionWhoCovers({},other)).resolves.toMatchObject({status:'error'});
    await expect(actionReturnBrief({},other)).resolves.toMatchObject({status:'error'});
    await expect(actionWhoCovers({date:'2027-02-30'},ctx)).resolves.toMatchObject({status:'error'});
    fake.accountType = 'app';
    await expect(actionReturnBrief({},ctx)).resolves.toMatchObject({status:'error'});
    expect(fake.reads).toHaveLength(0);
  });

  it('hides restricted history and never returns a draft map or a replacement version', async () => {
    fake.blocked = true;
    await expect(actionReturnBrief({},ctx)).resolves.toMatchObject({arrivals:0,issues:0,rows:[]});
    fake.records.set('covermap:abs_alex', { version:1, absenceId:'abs_alex', assignments:[] });
    await expect(actionWhoCovers({},ctx)).resolves.toMatchObject({status:'error'});
    fake.records.set(indexKey(ctx),[{ id:'abs_alex', accountId:'alex', createdBy:'alex', from:today(), to:today(), status:'planned' }]);
    await expect(actionWhoCovers({},ctx)).resolves.toMatchObject({message:expect.stringMatching(/No confirmed/)});
  });
});

describe('Jira issue preview and panel', () => {
  it('normalizes the Jira key and limits the response to routing fields visible to the caller', async () => {
    await expect(preview(' pay-123 ')).resolves.toEqual({
      key:'PAY-123',title:'Invoice correction',projectKey:'PAY',components:['Billing'],labels:['q4'],
    });
    expect(fake.request).toHaveBeenCalledWith(undefined, '/rest/api/3/issue/PAY-123?fields=summary,project,components,labels', 'GET');
    fake.blocked = true;
    await expect(preview('PAY-123')).rejects.toMatchObject({code:'permission'});
  });

  it('rejects invalid keys and missing or mismatched actors before any site request', async () => {
    for (const key of ['','PAY-0','PAY-123?x=2','PAY/123','123','A'.repeat(90)+'-1']) {
      await expect(preview(key)).rejects.toMatchObject({code:'invalid-input'});
    }
    for (const viewer of [{...ctx,accountId:''}, {...ctx,actor:'app'}, {...ctx,actor:'bob'}]) {
      await expect(preview('PAY-123',viewer)).rejects.toMatchObject({code:'permission'});
    }
    expect(fake.request).not.toHaveBeenCalled();
  });

  it('uses the host issue, not the issue named in the panel payload', async () => {
    const note = getResolver('issue.note')!;
    await expect(note({},ctx)).rejects.toMatchObject({code:'permission'});
    await expect(note({issueId:'99'} as never,{...ctx,issueId:'42'})).resolves.toMatchObject({owner:'Dee',matched:true});
    fake.blocked = true;
    await expect(note({},{...ctx,issueId:'42'})).rejects.toMatchObject({code:'permission'});
  });
});

describe('public entry points', () => {
  it('does not register dormant resolver or developer jobs', () => {
    expect(registeredNames()).toContain('issue.preview');
    expect(registeredNames().filter(n => /^(sample|audit|leave|backtest)\./.test(n))).toEqual([]);
    for (const key of ['sample','remove','mention','cover-seed','cover-fire','signals','explore']) expect(getJob('check:' + key)).toBeUndefined();
  });

  it('rejects retired steps, wrong accounts, missing tokens and non-development requests', async () => {
    vi.stubEnv('LOCUM_CHECK_TOKEN','test-only');
    vi.stubEnv('LOCUM_CHECK_AS','alex');
    try {
      const dev = {environmentType:'DEVELOPMENT'};
      const request = {headers:{'x-locum-check':['test-only']}, queryParameters:{as:['alex'],step:['ping']}};
      expect((await onCheck(request,dev)).statusCode).toBe(200);
      expect((await onCheck(request,{environmentType:'PRODUCTION'})).statusCode).toBe(404);
      expect((await onCheck({...request,headers:{}},dev)).statusCode).toBe(404);
      expect((await onCheck({...request,queryParameters:{as:['bob']}},dev)).statusCode).toBe(403);
      expect((await onCheck({...request,queryParameters:{as:['alex'],step:['cover-fire']}},dev)).statusCode).toBe(404);
    } finally { vi.unstubAllEnvs(); }
  });
});

