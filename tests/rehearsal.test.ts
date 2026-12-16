import {describe,expect,it} from 'vitest';
import {arrival, sample, samplePlan} from '../static/app/src/rehearsal';
import {addDays, buildCoverMap, decideCover, rebalance} from '../src/shared/engine';
import {today} from '../static/app/src/rehearsal';

describe('the isolated sample desk',()=>{
  const day = today();
  const end = addDays(day,6);
  const b = sample(day,end);
  const map = buildCoverMap(b);
  it('routes one owner to different stand-ins and holds the negotiation',()=>{
    expect(arrival(map,'component:OPS:Payments',day).cover).toBe('ben');
    expect(arrival(map,'component:OPS:Refunds',day).cover).toBe('maya');
    expect(arrival(map,'component:OPS:Partnerships',day)).toMatchObject({held:true,cover:null});
  });
  it('honours a manual choice for only its topic and date interval',()=>{
    const edited=decideCover(map,[{topic:'component:OPS:Payments',from:day,to:day,cover:'luc'}]);
    expect(arrival(edited,'component:OPS:Payments',day).cover).toBe('luc');
    expect(arrival(edited,'component:OPS:Payments',end).cover).toBe('ben');
    expect(arrival(edited,'component:OPS:Refunds',day).cover).toBe('maya');
  });
  it('changes a stand-in’s load without moving work held for the owner',()=>{
    const plan = samplePlan(day,end);
    const first = plan.rows.find(r=>r.item.key==='OPS-140')!;
    const work=rebalance(plan,[{rowId:first.rowId,to:'luc',selected:true}]);
    expect(work.loads.luc.items.some(i=>i.ref===first.rowId&&i.fromThisPlan)).toBe(true);
    expect(work.loads.ben.items.some(i=>i.ref===first.rowId)).toBe(false);
    expect(work.rows.find(r=>r.item.key==='OPS-142')!.decision.selected).toBe(false);
  });
});
