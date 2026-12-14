import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, verifySchedule } from '../src/scheduler.js';
import { paddedMinutes, uid } from '../src/model.js';
import { gathering, dish, step, T, M } from './helpers.js';

test('overage uses original duration, proportional ceiling, zero and overrides', () => {
  const g = gathering(), d = dish(g, 'Dish');
  for (const [base, expected] of [[60,70],[90,105],[120,140],[1,2]]) { d.steps[0].minutes = base; assert.equal(paddedMinutes(g, d.steps[0]), expected); }
  d.steps[0].extraPerHour = 0; assert.equal(paddedMinutes(g, d.steps[0]), 1);
  d.steps[0].kind = 'rest'; d.steps[0].extraPerHour = 60; assert.equal(paddedMinutes(g, d.steps[0]), 1);
});
test('two oven items occupy 230 minutes including one gap, without compounding', () => {
  const g = gathering(); dish(g,'First',120,400); dish(g,'Second',60,0);
  const r = schedule(g); assert.equal(r.status, 'ready', r.issues.join('\n'));
  assert.equal((r.rows.at(-1).end-r.rows[0].start)/M,230);
  assert.equal((r.rows[1].start-r.rows[0].end)/M,20);
  assert.deepEqual(schedule(g).rows,r.rows); assert.deepEqual(verifySchedule(g,r.rows),[]);
});
test('two immediately served items on one oven cannot be scheduled', () => {
  const g=gathering();dish(g,'A');dish(g,'B');const r=schedule(g);assert.equal(r.status,'conflict');assert.equal(r.rows.length,0);assert.match(r.issues.join(' '),/Oven/);
});
test('independent appliances can cook simultaneously and modes never create capacity',()=>{
  const g=gathering(),a=dish(g,'A'),b=dish(g,'B');g.resources.push({id:uid(),name:'Instant Pot',gapMinutes:null,windows:[]});b.steps[0].resources=[g.resources[1].id];
  let r=schedule(g);assert.equal(r.status,'ready');assert.equal(r.rows[0].start,r.rows[1].start);
  a.steps[0].mode='Pressure';b.steps[0].mode='Slow cook';a.steps[0].resources=b.steps[0].resources;assert.equal(schedule(g).status,'conflict');
});
test('multiple occasions across days retain separate targets, no filter shortcut',()=>{
  const g=gathering();dish(g,'Dinner');const b=dish(g,'Lunch');g.occasions.push({id:uid(),name:'Lunch',servingAt:T+18*60*M});b.occasionId=g.occasions[1].id;
  const r=schedule(g);assert.equal(r.status,'ready');assert.equal(r.rows.at(-1).end,T+18*60*M);
});
test('explicit holding reserves oven; rest off oven releases it; chain has no hidden gaps',()=>{
  const g=gathering(),a=dish(g,'A',60,0);step(a,'hold',60,[g.resources[0].id]);const b=dish(g,'B',30,240);
  let r=schedule(g);assert.equal(r.status,'ready');const ar=r.rows.filter(r=>r.dishId===a.id);assert.equal(ar[0].end,ar[1].start);
  assert.ok(r.rows.find(r=>r.dishId===b.id).end<=ar[0].start-20*M);
  a.steps[1].kind='rest';a.steps[1].resources=[];r=schedule(g);assert.equal(r.status,'ready');assert.ok(r.rows.find(r=>r.dishId===b.id).start>=r.rows.find(r=>r.stepId===a.steps[0].id).end+20*M);
});
test('cooking then explicit storage and reheating can span midnight',()=>{
  const g=gathering(),d=dish(g,'Make ahead',60,0);step(d,'store',24*60,[]);step(d,'reheat',30,[g.resources[0].id]);
  const r=schedule(g);assert.equal(r.status,'ready');assert.ok(r.rows[0].start<T-86400000);assert.equal(r.rows.at(-1).end,T);
});
test('availability applies to resources and hands-on people',()=>{
  const g=gathering(),d=dish(g,'A');g.resources[0].windows=[{start:T-30*M,end:T}];assert.equal(schedule(g).status,'conflict');
  g.resources[0].windows=[];const p={id:uid(),name:'Cook',windows:[{start:T-30*M,end:T}]};g.people.push(p);d.steps[0].personId=p.id;assert.equal(schedule(g).status,'conflict');
  p.windows=[];const b=dish(g,'B');b.steps[0].resources=[];b.steps[0].personId=p.id;assert.equal(schedule(g).status,'conflict');
});
test('appliance-specific zero gap override works',()=>{
  const g=gathering();g.resources[0].gapMinutes=0;dish(g,'A',60,70);dish(g,'B',60);const r=schedule(g);assert.equal(r.status,'ready');assert.equal(r.rows[0].end,r.rows[1].start);
});
test('cycle and unknown holding guidance block scheduling',()=>{
  const g=gathering(),d=dish(g,'A');d.canHold=null;assert.equal(schedule(g).status,'invalid');d.canHold=false;
  const b=dish(g,'B');d.steps[0].dependsOn=[b.steps[0].id];b.steps[0].dependsOn=[d.steps[0].id];assert.match(schedule(g).issues.join(' '),/cycle/);
});
test('cross-dish dependencies are enforced, including backtracking dish order',()=>{
  const g=gathering(),a=dish(g,'Sauce',20,120),b=dish(g,'Assemble',20);a.steps[0].resources=[];b.steps[0].dependsOn=[a.steps[0].id];const r=schedule(g);assert.equal(r.status,'ready');assert.ok(r.rows.find(r=>r.dishId===a.id).end<=r.rows.find(r=>r.dishId===b.id).start);
});
test('pins and actual work stay fixed; inconsistent locks report conflict',()=>{
  const g=gathering(),d=dish(g,'A',60,120);d.steps[0].pinnedStart=T-80*M;let r=schedule(g);assert.equal(r.status,'ready');assert.equal(r.rows[0].start,T-80*M);
  d.steps[0].progress={start:T-70*M,end:null};r=schedule(g,{now:T-65*M});assert.equal(r.status,'ready');assert.equal(r.rows[0].start,T-70*M);
  d.steps[0].progress={start:T-70*M,end:T-10*M};r=schedule(g,{now:T});assert.equal(r.status,'ready');assert.equal(r.rows[0].end,T-10*M);
});
test('completed prefix and remaining chain preserve actual timestamps after replanning',()=>{
  const g=gathering(),d=dish(g,'A',20,120);d.steps[0].progress={start:T-90*M,end:T-70*M};const next=step(d,'cook',20,[g.resources[0].id]);
  const r=schedule(g,{now:T-60*M});assert.equal(r.status,'ready',r.issues.join(' '));assert.equal(r.rows[0].start,T-90*M);assert.equal(r.rows[0].end,T-70*M);assert.equal(r.rows[1].start,T-60*M);
  next.pinnedStart=T-20*M;assert.equal(schedule(g,{now:T-60*M}).status,'conflict');
});
test('empty, limited search and horizon conflicts are distinct and never partial success',()=>{
  const g=gathering();assert.equal(schedule(g).status,'empty');dish(g,'A');assert.equal(schedule(g,{maxNodes:0}).status,'search-limit');g.planningStart=T-30*M;const r=schedule(g);assert.equal(r.status,'conflict');assert.equal(r.rows.length,0);
});
test('independent verifier rejects missing rows, malicious times, occupancy and gaps',()=>{
  const g=gathering();dish(g,'A',60,240);dish(g,'B');const r=schedule(g);assert.equal(r.status,'ready');
  assert.ok(verifySchedule(g,r.rows.slice(1)).length);
  const bad=structuredClone(r.rows);bad[0].start=NaN;assert.ok(verifySchedule(g,bad).length);
  const overlap=structuredClone(r.rows);overlap[0].start=overlap[1].start;overlap[0].end=overlap[1].end;assert.ok(verifySchedule(g,overlap).some(x=>/overlap/.test(x)));
});
test('deterministic varied menus satisfy all independent invariants',()=>{
  for(let i=1;i<=50;i++){
    const g=gathering();g.extraPerHour=i%20;g.gapMinutes=i%30;
    for(let j=0;j<1+i%5;j++)dish(g,`Dish ${j}`,10+(i*j+17)%90,600);
    const r=schedule(g);assert.equal(r.status,'ready',r.issues.join(' '));assert.deepEqual(verifySchedule(g,r.rows),[]);
  }
});
