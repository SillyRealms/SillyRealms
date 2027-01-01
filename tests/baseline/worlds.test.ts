import {it,expect} from 'vitest';
import {createReadStream} from 'node:fs';
import {innBundle} from '../fixtures/shop.js';
import {world,local,global,conflict} from '../fixtures/world.js';

it.skipIf(!process.env.SR_TEST_WORLDS)('exposes the supplied inn ledger definitions without automatically saving a ledger',async()=>{
  const {library,saves,thread,sessions,vault,state,read}=await world();

  const {id:worldId}=await library.import({format:'zip',bytes:await innBundle()});
  const {sessionId}=saves.create({worldId,expectedRevision:1,userCharacterId:'keeper',openingId:'morning-service'});
  expect(sessions.get(sessionId).title).toBe('小馆开门');
  expect(state.query(sessionId,{target:local})).toEqual([]);
  const target={sessionId,threadId:'main'};
  const run=thread.tip(target)!;
  expect(thread.runData(target,run.runId,'world').get('state')).toBeNull();
  expect(state.query(sessionId,{target:{scope:'run'}})).toEqual([]);
  const definition=read.display(sessionId)!;
  const fields=definition.state!.run!;
  expect(Object.fromEntries(fields.map(({id,value})=>[id,value]))).toEqual({
    money:500,isOpen:true,businessDay:1,reputation:60,
    orders:[{table:'熟客桌',served:'麻婆豆腐一盘',pending:'米饭两碗、炒青菜一盘'}],
    inventory:expect.arrayContaining([{name:'米饭',count:12,unit:'碗'},{name:'青菜',count:6,unit:'份'}]),
  });
  expect(definition.openings[0]?.content).toContain('对面的包子铺');
  const resources=definition.resources.flatMap(group=>group.items);
  const portraits=resources.filter(item=>item.characterIds);
  expect(portraits).toHaveLength(18);
  expect(resources).toHaveLength(23);
  expect([...new Set(portraits.flatMap(p=>p.characterIds!))].sort()).toEqual(['keeper','li-niaoer','li-yuer']);
  const runTarget={scope:'run',runId:run.runId};
  const updates=fields.map(({id,value})=>({path:id,value}));
  expect(state.update(sessionId,{target:runTarget,updates}).every(r=>r.success)).toBe(true);
  expect(state.update(sessionId,{target:runTarget,updates:[{path:'money',value:415}]}).at(0)?.success).toBe(true);
  expect(state.query(sessionId,{target:{scope:'run'},paths:['money']})).toEqual([{path:'money',value:415}]);
  expect(vault.reads).toBe(0);
},30000);
it('keeps both driving lessons on replacement and reads actual component dependencies',async()=>{
  const {library,saves,thread,sessions,state,read}=await world();
  const incoming=()=>({format:'zip' as const,bytes:createReadStream('apps/server/dist/bootstrap/preinstall/worlds/sr-world-driving-lesson.zip')});
  const {id:worldId}=await library.import(incoming());
  const start=(openingId:string)=>saves.create({worldId,expectedRevision:1,userCharacterId:'brother',openingId}).sessionId;
  const a=start('harbor'),b=start('s-course');
  state.update(a,{target:local,updates:[{path:'lesson.version',value:3}]});
  state.update(a,{target:global,updates:[{path:'voiceDefaults.enabled',value:true}]});
  const before=sessions.get(a);
  const t={sessionId:a,threadId:'main'},old=thread.tip(t);
  const {token}=await conflict(library.import(incoming()));
  const updated=await library.import(incoming(),{token,action:'replace',targetId:worldId});
  expect(updated.publication.release.version).toBe('1.2.5');
  expect(updated.id).toBe(worldId);
  expect(thread.tip(t)).toEqual(old);
  expect(sessions.get(a)).toEqual(before);
  expect(read.binding(b)?.openingId).toBe('s-course');
  expect(state.query(b,{target:local,paths:['lesson.version']})[0]?.value).toBe(2);
  expect(state.query(b,{target:global,paths:['voiceDefaults.enabled']})[0]?.value).toBe(true);
  expect(state.query(a,{target:local,paths:['lesson.version']})[0]?.value).toBe(3);
  const [stage]=await read.components(worldId,['DrivingStage']);
  expect(stage?.files['components/DrivingStage.tsx']).toBeTruthy();
  expect(Object.keys(stage!.files).length).toBeGreaterThan(1);
},30000);
