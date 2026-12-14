import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, planOptions, verifySchedule } from '../src/scheduler.js';
import { expandActivities, newActivity, activityConflict } from '../src/activities.js';
import { uid, validate, paddedMinutes } from '../src/model.js';
import { exportDocument, parseImport } from '../src/transfer.js';
import { parseLocal, localInput } from '../src/time.js';
import { gathering, dish, T, M } from './helpers.js';
function meal(g, props={}) { const a={...newActivity(g,uid()),name:'Family dinner',repeat:'daily',startTime:'17:00',endTime:'18:00',...props};g.activities.push(a);return a; }

test('family meal moves preparation earlier and the exact meal boundary is allowed',()=>{
 const g=gathering(),d=dish(g,'Prep',30,120);d.steps[0].kind='prep';meal(g);
 const r=schedule(g);assert.equal(r.status,'ready',r.issues.join(' '));assert.equal(r.rows[0].end,T-60*M);assert.deepEqual(verifySchedule(g,r.rows),[]);
 d.canHold=false;assert.equal(schedule(g).status,'conflict');
});
test('unattended cooking can span a meal; handoffs inside the break cannot',()=>{
 const g=gathering(),d=dish(g,'Long roast',180,0);g.occasions[0].servingAt=T+30*M;meal(g);
 let r=schedule(g);assert.equal(r.status,'ready');assert.ok(r.rows[0].start<T-60*M&&r.rows[0].end>T);
 d.steps[0].minutes=30;g.occasions[0].servingAt=T-30*M;assert.equal(schedule(g).status,'conflict');
 d.canHold=true;d.holdMinutes=120;d.holdMethod='Recipe-approved hold';r=schedule(g);assert.equal(r.status,'ready');assert.equal(r.rows[0].end,T-60*M);
});
test('hand-on override and assigned cook reserve attention throughout a cook step',()=>{
 const g=gathering(),d=dish(g,'Watch stove',180,0);g.occasions[0].servingAt=T+30*M;meal(g);d.steps[0].handsOn=true;assert.equal(schedule(g).status,'conflict');
 d.steps[0].handsOn=false;assert.equal(schedule(g).status,'ready');g.people.push({id:uid(),name:'Cook',windows:[]});d.steps[0].personId=g.people[0].id;assert.equal(schedule(g).status,'conflict');
});
test('all-kitchen and targeted appliance blocks also stop unattended cooking',()=>{
 const g=gathering(),d=dish(g,'Roast',180,0);g.occasions[0].servingAt=T+30*M;const a=meal(g,{scope:'all'});assert.equal(schedule(g).status,'conflict');
 a.scope='selected';a.resourceIds=[g.resources[0].id];assert.equal(schedule(g).status,'conflict');d.steps[0].resources=[];assert.equal(schedule(g).status,'ready');
});
test('targeted cook block affects that person, not other cooks',()=>{
 const g=gathering(),d=dish(g,'Prep',30,0);g.people.push({id:uid(),name:'A',windows:[]},{id:uid(),name:'B',windows:[]});d.steps[0].personId=g.people[0].id;d.steps[0].resources=[];
 meal(g,{scope:'selected',personIds:[g.people[0].id]});assert.equal(schedule(g).status,'conflict');d.steps[0].personId=g.people[1].id;assert.equal(schedule(g).status,'ready');
});
test('daily and overnight blocks expand in local calendar days including DST',()=>{
 const g=gathering();g.zone='America/Los_Angeles';g.planningStart=parseLocal('2027-03-13T00:00',g.zone);g.occasions[0].servingAt=parseLocal('2027-03-15T20:00',g.zone);
 meal(g,{startTime:'12:00',endTime:'13:00'});let blocks=expandActivities(g);assert.equal(blocks.length,3);assert.equal(blocks[1].start-blocks[0].start,23*60*M);assert.equal(localInput(blocks[1].start,g.zone),'2027-03-14T12:00');
 g.activities[0].startTime='23:00';g.activities[0].endTime='07:00';blocks=expandActivities(g);assert.equal(localInput(blocks[0].start,g.zone),'2027-03-12T23:00');assert.equal(localInput(blocks[0].end,g.zone),'2027-03-13T07:00');
 g.activities[0].startTime='02:30';g.activities[0].endTime='03:30';assert.match(validate(g,{scheduling:true}).join(' '),/does not exist/);
});
test('one-date blocks do not repeat; invalid scope and references are rejected',()=>{
 const g=gathering();dish(g,'Dish');const a=meal(g,{repeat:'once',date:'2027-01-01'});assert.equal(expandActivities(g).length,1);
 a.scope='selected';a.resourceIds=['missing'];assert.match(validate(g).join(' '),/Missing cook/);a.resourceIds=[];assert.match(validate(g).join(' '),/at least one/);
 a.scope='hands-on';a.startTime=a.endTime;assert.match(validate(g).join(' '),/Invalid time/);
});
test('both start times are complete plans constrained by holding limits and breaks',()=>{
 const g=gathering(),d=dish(g,'Dinner',60,240);meal(g,{startTime:'12:00',endTime:'13:00'});const r=planOptions(g);assert.equal(r.status,'ready');assert.equal(r.rows[0].start,T-70*M);
 assert.equal(r.earliestPlan.rows[0].start,T-300*M);assert.equal(r.earliestPlan.earliestComplete,true);assert.deepEqual(verifySchedule(g,r.earliestPlan.rows),[]);
 g.planningStart=T-200*M;const bounded=planOptions(g);assert.equal(bounded.earliestPlan.rows[0].start,g.planningStart);
});
test('earliest time respects blocked preparation rather than just subtracting holding limit',()=>{
 const g=gathering(),d=dish(g,'Prep',60,360);d.steps[0].kind='prep';meal(g,{startTime:'11:00',endTime:'13:00'});
 const r=planOptions(g);assert.equal(r.status,'ready');assert.equal(r.earliestPlan.rows[0].start,T-300*M);assert.equal(r.earliestPlan.earliestComplete,true);
});
test('an exhausted optimization retains a verified option without claiming earliest proof',()=>{
 const g=gathering();dish(g,'A',60,240);const late=schedule(g);const early=schedule(g,{preference:'earliest',maxNodes:0,seedRows:late.rows});assert.equal(early.status,'ready');assert.equal(early.earliestComplete,false);assert.deepEqual(verifySchedule(g,early.rows),[]);
});
test('independent verification uses input attention, not forged output metadata',()=>{
 const g=gathering(),d=dish(g,'Prep',30,0);const r=schedule(g);d.steps[0].kind='prep';meal(g);r.rows[0].handsOn=false;assert.match(verifySchedule(g,r.rows).join(' '),/blocked time/);
});
test('activities and earlier plans round-trip; invalid alternate rows are rejected',()=>{
 const g=gathering();dish(g,'Dinner',60,240);meal(g);g.schedule=planOptions(g);const text=exportDocument(g);assert.deepEqual(parseImport(text).gathering,g);
 const doc=JSON.parse(text);doc.gathering.schedule.earliestPlan.rows[0].start=T;assert.throws(()=>parseImport(JSON.stringify(doc)),/earlier-start/);
});
test('legacy exports without activity/attention fields remain readable',()=>{
 const g=gathering(),d=dish(g,'Legacy');delete g.activities;delete d.steps[0].handsOn;g.schedule=schedule(g);assert.equal(parseImport(exportDocument(g)).gathering.dishes[0].name,'Legacy');
});
