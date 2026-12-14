import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocal, localInput } from '../src/time.js';
import { exportDocument, parseImport, importedCopy } from '../src/transfer.js';
import { schedule } from '../src/scheduler.js';
import { validate } from '../src/model.js';
import { timerState } from '../src/timers.js';
import { gathering, dish, T, M } from './helpers.js';

test('local dates use event zone independent of machine zone',()=>{
  const t=parseLocal('2027-01-02T18:00','America/Los_Angeles');assert.equal(t,Date.UTC(2027,0,3,2));assert.equal(localInput(t,'America/Los_Angeles'),'2027-01-02T18:00');
  assert.throws(()=>parseLocal('2027-02-30T18:00','UTC'));assert.throws(()=>parseLocal('2027-01-02T18:00','bad/zone'));
});
test('reject missing and repeated DST times; accept valid transitions',()=>{
  assert.throws(()=>parseLocal('2027-03-14T02:30','America/Los_Angeles'),/does not exist/);
  assert.throws(()=>parseLocal('2027-11-07T01:30','America/Los_Angeles'),/twice/);
  assert.equal(localInput(parseLocal('2027-03-14T03:30','America/Los_Angeles'),'America/Los_Angeles'),'2027-03-14T03:30');
});
test('JSON round trip includes schedule, overrides and all local state',()=>{
  const g=gathering();dish(g,'<script>literal name</script>');g.resources[0].gapMinutes=0;g.schedule=schedule(g);const text=exportDocument(g);assert.deepEqual(parseImport(text).gathering,g);
});
test('copied import resets progress, pins, revision and accepted plan',()=>{
  const g=gathering(),d=dish(g,'A');g.revision=9;d.steps[0].pinnedStart=T-70*M;d.steps[0].progress={start:T-70*M,end:null};const c=importedCopy(g);assert.notEqual(c.id,g.id);assert.equal(c.revision,0);assert.equal(c.schedule,null);assert.equal(c.dishes[0].steps[0].progress,null);assert.equal(c.dishes[0].steps[0].pinnedStart,null);
});
test('stale exports preserve progress, discard stale reservations and disclose it',()=>{
  const g=gathering(),d=dish(g,'A');g.schedule=schedule(g);g.schedule.stale=true;d.steps[0].progress={start:T-70*M,end:null};const doc=parseImport(exportDocument(g));assert.equal(doc.scheduleWasStale,true);assert.equal(doc.gathering.schedule,null);assert.deepEqual(doc.gathering.dishes[0].steps[0].progress,d.steps[0].progress);
});
test('imports reject future versions, invalid references and hostile/malformed documents',()=>{
  const g=gathering();dish(g,'A');const doc=JSON.parse(exportDocument(g));doc.schemaVersion=999;assert.throws(()=>parseImport(JSON.stringify(doc)),/Unsupported/);
  doc.schemaVersion=1;doc.gathering.dishes[0].steps[0].resources=['missing'];assert.throws(()=>parseImport(JSON.stringify(doc)),/appliance/);
  assert.throws(()=>parseImport('{bad'));assert.throws(()=>parseImport(' '.repeat(2*1024*1024+1)),/2 MB/);
  assert.ok(validate(null).length);assert.ok(validate({...g,resources:[null]}).length);
});
test('restored recipe deadlines ignore reserved allowance',()=>{
  const g=gathering(),d=dish(g,'A',60);const s=d.steps[0];s.progress={start:T-60*M,end:null};const timer=timerState(s,T);assert.equal(timer.recipeDue,T);assert.equal(timer.remainingMs,0);assert.equal(timerState(s,T+10*M).overdueMs,10*M);
});
