import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {MAX_INPUT,parseScenario,validateScenario,normalizeSettings,simulate,compareStrategies,scenarioFor} from './core.mjs';
const e=(id,entity,revision,value='ok')=>({id,entity,revision,value});
const d=(eventId,at,result='ack')=>({eventId,at,result});
const one={events:[e('x','a',1)],deliveries:[d('x',1)]};
test('mixed fixture comparison matches hand-calculated reference',()=>{
 const r=compareStrategies(scenarioFor('mixed'),{maxRetries:1,retryDelay:5});
 assert.deepEqual(r.map(x=>[x.summary.attempts,x.summary.autoRetries,x.summary.duplicateEffects,x.summary.entitiesDiverged,x.summary.unresolvedEvents,x.summary.unackedChains]),[[9,2,2,2,0,0],[9,2,0,2,0,0],[9,2,0,0,0,0]]);
 assert.equal(r[2].summary.staleSkipped,2);
});
test('dedupe alone cannot prevent stale distinct event overwrite',()=>{
 const [u,dedupe,g]=compareStrategies(scenarioFor('stale'));
 assert.equal(u.entities[0].actualValue,'active');assert.equal(dedupe.entities[0].actualValue,'active');assert.equal(g.entities[0].actualValue,'canceled');
 assert.equal(g.summary.staleSkipped,1);
});
test('commit without ACK repeats unguarded business effect',()=>{
 const [u,dedupe,g]=compareStrategies(scenarioFor('ack'));
 assert.equal(u.summary.duplicateEffects,1);assert.equal(dedupe.summary.duplicateEffects,0);assert.equal(g.timeline[1].status,'duplicate_skipped');
 assert.equal(g.summary.unackedChains,1); // explicit second delivery doesn't relabel original chain
});
test('failed before commit does not claim event or advance state',()=>{
 const r=simulate({events:[e('a','x',1)],deliveries:[d('a',1,'fail_before'),d('a',2)]},'dedupe');
 assert.equal(r.timeline[0].stateRevision,null);assert.equal(r.timeline[1].status,'committed');assert.equal(r.summary.unresolvedEvents,0);
});
test('default retry not enabled',()=>{
 const r=simulate(scenarioFor('missing'),'revision');assert.equal(r.summary.attempts,1);assert.equal(r.summary.unresolvedEvents,2);assert.equal(r.summary.entitiesDiverged,2);
});
test('retry recovers failed event but not an event never dispatched',()=>{
 const r=simulate(scenarioFor('missing'),'revision',{maxRetries:1,retryDelay:3});
 assert.equal(r.timeline[1].at,4);assert.deepEqual(r.summary.unresolvedEventsIds,['e2']);assert.equal(r.summary.entitiesDiverged,1);assert.equal(r.summary.unackedChains,0);
});
test('retry exhaustion explicit and bounded',()=>{
 const r=simulate({events:[e('a','x',1)],deliveries:[d('a',1,'fail_before')]},'revision',{maxRetries:4,retryDelay:3,retryResult:'fail_before'});
 assert.deepEqual(r.timeline.map(t=>t.at),[1,4,7,10,13]);assert.equal(r.summary.autoRetries,4);assert.equal(r.summary.unackedChains,1);assert.equal(r.summary.unresolvedEvents,1);
});
test('lost ACK with retry resolved by atomic ID guard',()=>{
 const r=simulate({events:[e('a','x',1)],deliveries:[d('a',1,'commit_lost_ack')]},'revision',{maxRetries:2,retryResult:'commit_lost_ack'});
 assert.deepEqual(r.timeline.map(t=>t.status),['committed_ack_lost','duplicate_skipped']);assert.equal(r.summary.unackedChains,0);
});
test('same-time explicit deliveries precede generated retries',()=>{
 const r=simulate({events:[e('a','x',1),e('b','x',2)],deliveries:[d('a',0,'fail_before'),d('b',3)]},'unguarded',{maxRetries:1,retryDelay:3});
 assert.deepEqual(r.timeline.map(t=>t.eventId),['a','b','a']);assert.equal(r.entities[0].actualRevision,1);
});
test('input order breaks explicit equal-time ties',()=>{
 const r=simulate({events:[e('a','x',1),e('b','x',2)],deliveries:[d('b',2),d('a',2)]},'unguarded');
 assert.deepEqual(r.timeline.map(t=>t.eventId),['b','a']);assert.equal(r.entities[0].actualRevision,1);
});
test('revision guard is per entity, not global',()=>{
 const r=simulate({events:[e('a','x',100),e('b','y',1)],deliveries:[d('a',1),d('b',2)]},'revision');
 assert.equal(r.summary.entitiesDiverged,0);assert.equal(r.summary.staleSkipped,0);
});
test('stale guard marks event resolved without executing effect',()=>{
 const r=simulate({events:[e('a','x',1),e('b','x',2)],deliveries:[d('b',1),d('a',2,'fail_before'),d('a',3)]},'revision',{maxRetries:2});
 assert.deepEqual(r.timeline.map(t=>t.status),['committed','stale_skipped','duplicate_skipped']);assert.equal(r.summary.unresolvedEvents,0);assert.equal(r.summary.autoRetries,0);
});
test('model detects missing event even when later snapshot matches',()=>{
 const r=simulate({events:[e('a','x',1),e('b','x',2)],deliveries:[d('b',1)]},'revision');assert.equal(r.summary.entitiesDiverged,0);assert.deepEqual(r.summary.unresolvedEventsIds,['a']);
});
test('empty delivery list valid: all intended events unresolved',()=>{
 const r=simulate({events:[e('a','x',1)],deliveries:[]},'revision');assert.equal(r.summary.attempts,0);assert.equal(r.summary.unresolvedEvents,1);assert.equal(r.entities[0].actualRevision,null);
});
test('rejects unknown, duplicate, malformed and ambiguous event schema',()=>{
 for(const bad of [{},{events:[],deliveries:[]},{events:[e('a','x',1),e('a','y',1)],deliveries:[]},{events:[e('a','x',1),e('b','x',1)],deliveries:[]},{events:[e('bad id','x',1)],deliveries:[]},{events:[e('a','x',0)],deliveries:[]},{events:[{...e('a','x',1),secret:'nope'}],deliveries:[]},{events:[e('a','x',1,'abc\nxyz')],deliveries:[]},{events:[e('a','x',1)],deliveries:[d('x',1)]},{events:[e('a','x',1)],deliveries:[d('a',-1)]},{events:[e('a','x',1)],deliveries:[d('a',1,'banana')]}])assert.throws(()=>validateScenario(bad));
});
test('rejects oversized or malformed JSON and count caps',()=>{
 assert.throws(()=>parseScenario('{'));assert.throws(()=>parseScenario('x'.repeat(MAX_INPUT+1)),/256 KiB/);
 assert.throws(()=>validateScenario({events:Array.from({length:201},(_,i)=>e('id'+i,'x',i+1)),deliveries:[]}));
 assert.throws(()=>validateScenario({events:[e('a','x',1)],deliveries:Array.from({length:501},()=>d('a',1))}));
});
test('retry setting bounds and unknowns',()=>{
 assert.deepEqual(normalizeSettings(),{maxRetries:0,retryDelay:5,retryResult:'ack'});
 for(const bad of [{maxRetries:5},{maxRetries:1.2},{retryDelay:0},{retryDelay:100001},{retryResult:'x'},{url:'http://localhost'}])assert.throws(()=>normalizeSettings(bad));
 assert.throws(()=>simulate(one,'invalid'));
});
test('scenario built-in and file example agree',()=>assert.deepEqual(parseScenario(readFileSync(new URL('./scenario.json',import.meta.url),'utf8')),scenarioFor('mixed')));
test('determinism and no mutation',()=>{
 const a=scenarioFor('mixed'),snapshot=JSON.stringify(a);
 const b=simulate(a,'revision',{maxRetries:2}),c=simulate(a,'revision',{maxRetries:2});
 assert.deepEqual(b,c);assert.equal(JSON.stringify(a),snapshot);
});
function permutations(a){return a.length===0?[[]]:a.flatMap((x,i)=>permutations(a.filter((_,j)=>i!==j)).map(p=>[x,...p]));}
test('independent reference: all 24 permutations including repeated IDs preserve latest revision only when guarded',()=>{
 const events=[e('a','x',1),e('b','x',2),e('c','x',3)];
 for(const ordering of permutations(['a','b','c','b'])){
   const scenario={events,deliveries:ordering.map((id,i)=>d(id,i))};
   const u=simulate(scenario,'unguarded'),g=simulate(scenario,'revision');
   assert.equal(u.entities[0].actualRevision,events.find(x=>x.id===ordering.at(-1)).revision);
   assert.equal(u.summary.duplicateEffects,1);assert.equal(g.entities[0].actualRevision,3);assert.equal(g.summary.duplicateEffects,0);assert.equal(g.summary.unresolvedEvents,0);
 }
});
test('attempt accounting invariants over scenarios, policies and settings',()=>{
 for(const scenario of ['mixed','stale','ack','missing'].map(scenarioFor))for(const maxRetries of [0,1,4])for(const retryResult of ['ack','fail_before','commit_lost_ack'])for(const r of compareStrategies(scenario,{maxRetries,retryResult})){
   const s=r.summary;assert.equal(s.attempts,scenario.deliveries.length+s.autoRetries);assert.equal(s.attempts,s.acked+s.unacked);assert.equal(s.unacked,s.failedBeforeCommit+s.lostAck);assert.ok(s.unackedChains<=scenario.deliveries.length);assert.ok(s.entitiesDiverged<=r.entities.length);
 }
});
test('CLI report and gate exit codes',()=>{
 const run=(...opts)=>spawnSync(process.execPath,['cli.mjs','scenario.json',...opts],{encoding:'utf8',cwd:new URL('.',import.meta.url)});
 const ok=run('--retries','1','--gate','revision');assert.equal(ok.status,0);assert.equal(JSON.parse(ok.stdout).results[2].summary.entitiesDiverged,0);
 assert.equal(run('--retries','1','--gate','unguarded').status,2);assert.equal(run('--retries','5').status,1);
});
