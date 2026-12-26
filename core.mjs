// HookOrder Lab 0.1.0 — deterministic, network-free teaching model.
export const MAX_INPUT = 256 * 1024;
export const MAX_EVENTS = 200;
export const MAX_DELIVERIES = 500;
export const RESULTS = ['ack', 'fail_before', 'commit_lost_ack'];
export const MODES = ['unguarded', 'dedupe', 'revision'];
const idOK = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(x);
const safeInt = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;
const valueOK = x => typeof x === 'string' && x.length <= 120 && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(x);
const fail = msg => { throw new Error(msg); };
const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
const exact = (obj, keys, label) => {
  if (!isObj(obj) || Object.keys(obj).length !== keys.length || keys.some(k => !Object.hasOwn(obj,k))) fail(label + ': expected exactly ' + keys.join(', '));
};

export function validateScenario(input) {
  exact(input, ['events','deliveries'], 'Scenario');
  if (!Array.isArray(input.events) || input.events.length < 1 || input.events.length > MAX_EVENTS) fail('events must contain 1–200 entries');
  if (!Array.isArray(input.deliveries) || input.deliveries.length > MAX_DELIVERIES) fail('deliveries must contain 0–500 entries');
  const ids = new Set(), revisions = new Set();
  const events = input.events.map((e, i) => {
    const label='events['+i+']';
    exact(e, ['id','entity','revision','value'], label);
    if (!idOK(e.id) || !idOK(e.entity)) fail(label+': invalid id or entity (ASCII letters/digits . _ : -, 1–64 chars)');
    if (!safeInt(e.revision,1,1e9) || !valueOK(e.value)) fail(label+': invalid revision or value');
    if (ids.has(e.id)) fail(label+': duplicate event id');
    const k=JSON.stringify([e.entity,e.revision]);
    if (revisions.has(k)) fail(label+': duplicate revision for entity; ambiguous snapshot ordering');
    ids.add(e.id); revisions.add(k);
    return {id:e.id,entity:e.entity,revision:e.revision,value:e.value};
  });
  const deliveries = input.deliveries.map((d,i)=>{
    const label='deliveries['+i+']';
    exact(d,['eventId','at','result'],label);
    if (!ids.has(d.eventId)) fail(label+': unknown eventId');
    if (!safeInt(d.at,0,1e9)) fail(label+': at must be a nonnegative integer ≤ 1000000000');
    if (!RESULTS.includes(d.result)) fail(label+': invalid result');
    return {eventId:d.eventId,at:d.at,result:d.result};
  });
  return {events,deliveries};
}

export function parseScenario(text) {
  if (typeof text!=='string' || new TextEncoder().encode(text).length > MAX_INPUT) fail('Scenario exceeds 256 KiB');
  let value;
  try { value=JSON.parse(text); } catch { fail('Invalid JSON'); }
  return validateScenario(value);
}
export function normalizeSettings(settings={}) {
  if(!isObj(settings))fail('Settings must be an object');
  const allowed=['maxRetries','retryDelay','retryResult'];
  if(Object.keys(settings).some(k=>!allowed.includes(k)))fail('Unknown retry setting');
  const {maxRetries=0,retryDelay=5,retryResult='ack'}=settings;
  if (!safeInt(maxRetries,0,4)) fail('maxRetries must be an integer between 0 and 4');
  if (!safeInt(retryDelay,1,100000)) fail('retryDelay must be an integer between 1 and 100000');
  if (!RESULTS.includes(retryResult)) fail('Invalid retry result');
  return {maxRetries,retryDelay,retryResult};
}
const sortDelivery=(a,b)=>a.at-b.at || a.order-b.order;
const entityOrder=(a,b)=>a.entity<b.entity?-1:a.entity>b.entity?1:0;

export function simulate(input, mode='unguarded', settings={}) {
  if(!MODES.includes(mode))fail('Unknown receiver strategy');
  const scenario=validateScenario(input), opts=normalizeSettings(settings);
  const eventMap=new Map(scenario.events.map(e=>[e.id,e]));
  const expected=new Map();
  for (const e of scenario.events) {
    if(!expected.has(e.entity)||expected.get(e.entity).revision<e.revision)expected.set(e.entity,e);
  }
  const queue=scenario.deliveries.map((d,i)=>({...d,order:i,chain:i,retry:0}));
  let order=queue.length;
  const seen=new Set(), resolved=new Set(), state=new Map(), effects=new Map(), timeline=[];
  let acked=0, failed=0, lostAck=0, duplicateSkipped=0, staleSkipped=0, staleWrites=0, retryCount=0, retriesExhausted=0;
  while(queue.length) {
    queue.sort(sortDelivery);
    const d=queue.shift(), e=eventMap.get(d.eventId);
    let status, ack=false;
    const before=state.get(e.entity);
    if(d.retry)retryCount++;
    // Duplicate and stale guards are evaluated before the simulated business handler.
    // Atomic deduplication + state change is modeled; concurrency is deliberately excluded.
    if(mode!=='unguarded' && seen.has(e.id)) {
      status='duplicate_skipped'; duplicateSkipped++; ack=true;
    } else if(mode==='revision' && before && e.revision < before.revision) {
      status='stale_skipped'; staleSkipped++; seen.add(e.id); resolved.add(e.id); ack=true;
    } else if(d.result==='fail_before') {
      status='failed_before_commit'; failed++;
    } else {
      if(before && e.revision < before.revision)staleWrites++;
      state.set(e.entity,e);
      effects.set(e.id,(effects.get(e.id)||0)+1);
      seen.add(e.id); resolved.add(e.id);
      if(d.result==='ack'){status='committed';ack=true;}
      else {status='committed_ack_lost';lostAck++;}
    }
    if(ack)acked++;
    if(!ack && d.retry < opts.maxRetries) {
      // Fixed-delay, synthetic retry per original delivery chain, not a provider schedule.
      queue.push({eventId:e.id,at:d.at+opts.retryDelay,result:opts.retryResult,order:order++,chain:d.chain,retry:d.retry+1});
    } else if(!ack) retriesExhausted++;
    const after=state.get(e.entity);
    timeline.push({at:d.at,chain:d.chain+1,retry:d.retry,eventId:e.id,entity:e.entity,revision:e.revision,requestedResult:d.result,status,ack,stateRevision:after?.revision??null});
  }
  const entities=[...expected.values()].sort(entityOrder).map(e=>{
    const a=state.get(e.entity);
    return {entity:e.entity,expectedRevision:e.revision,expectedValue:e.value,actualRevision:a?.revision??null,actualValue:a?.value??null,match:a?.revision===e.revision};
  });
  const duplicateEffects=[...effects.values()].reduce((sum,x)=>sum+Math.max(0,x-1),0);
  return {
    mode,settings:opts,summary:{
      attempts:timeline.length,autoRetries:retryCount,acked,unacked:timeline.length-acked,failedBeforeCommit:failed,lostAck,duplicateSkipped,staleSkipped,
      staleWrites,duplicateEffects,entitiesDiverged:entities.filter(e=>!e.match).length,
      unresolvedEvents:scenario.events.filter(e=>!resolved.has(e.id)).length,
      unresolvedEventsIds:scenario.events.filter(e=>!resolved.has(e.id)).map(e=>e.id),
      unackedChains:retriesExhausted,
    },entities,timeline
  };
}
export function compareStrategies(scenario,settings={}) {
  return MODES.map(mode=>simulate(scenario,mode,settings));
}

export const SCENARIOS = {
  mixed: {
    title:'Mixed delivery incident',
    description:'Newer snapshots arrive first, older snapshots arrive late, a commit loses its ACK, an event fails before commit, and one entity updates normally.',
    events:[
      {id:'evt-101',entity:'subscription-A',revision:1,value:'active'},
      {id:'evt-102',entity:'subscription-A',revision:2,value:'canceled'},
      {id:'evt-201',entity:'order-B',revision:1,value:'paid'},
      {id:'evt-301',entity:'profile-C',revision:1,value:'pending'},
      {id:'evt-302',entity:'profile-C',revision:2,value:'confirmed'},
      {id:'evt-401',entity:'shipment-D',revision:1,value:'dispatched'},
    ],
    deliveries:[
      {eventId:'evt-102',at:1,result:'ack'},
      {eventId:'evt-101',at:2,result:'ack'},
      {eventId:'evt-201',at:3,result:'commit_lost_ack'},
      {eventId:'evt-301',at:4,result:'fail_before'},
      {eventId:'evt-302',at:5,result:'ack'},
      {eventId:'evt-401',at:6,result:'ack'},
      {eventId:'evt-201',at:12,result:'ack'},
    ]
  },
  stale: {
    title:'Out-of-order snapshot',
    description:'A cancellation arrives before an older activation. Distinct event IDs mean ordinary deduplication is insufficient.',
    events:[{id:'old',entity:'subscription-X',revision:1,value:'active'},{id:'new',entity:'subscription-X',revision:2,value:'canceled'}],
    deliveries:[{eventId:'new',at:1,result:'ack'},{eventId:'old',at:2,result:'ack'}]
  },
  ack: {
    title:'Commit succeeded, ACK lost',
    description:'The state change was committed, but the sender did not receive confirmation. A repeat can re-run the business effect.',
    events:[{id:'p1',entity:'invoice-X',revision:1,value:'paid'}],
    deliveries:[{eventId:'p1',at:1,result:'commit_lost_ack'},{eventId:'p1',at:4,result:'ack'}]
  },
  missing: {
    title:'Failure and missing delivery',
    description:'One event fails before commit, another is never dispatched. A recovery retry can resolve the first but not the unknown delivery.',
    events:[{id:'e1',entity:'order-X',revision:1,value:'paid'},{id:'e2',entity:'shipment-Y',revision:1,value:'sent'}],
    deliveries:[{eventId:'e1',at:1,result:'fail_before'}]
  },
};
export const scenarioFor = key => {
  const x=SCENARIOS[key];
  if(!Object.hasOwn(SCENARIOS,key))fail('Unknown scenario');
  return validateScenario({events:x.events,deliveries:x.deliveries});
};
