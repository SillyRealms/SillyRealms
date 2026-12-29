import {expect,it,onTestFinished} from 'vitest';
import {openDatabase} from '../../infra/sqlite/connection.js';
import {createScratch} from '../../infra/files/scratch.js';
import {createPresets,schema,type Preset} from './index.js';

it('uses one upsert without lookup, projects only the page and never writes back on execution',async()=>{
  const dir=await createScratch(),db=openDatabase(dir);
  onTestFinished(async()=>{db.close();await dir.dispose();});
  db.exec(schema);
  const statements:string[]=[];
  const tracked={...db,prepare(sql:string){
    const statement=db.prepare(sql);
    return new Proxy(statement,{get(target,key){
      const method=Reflect.get(target,key);
      if(typeof method!=='function')return method;
      return (...args:unknown[])=>{statements.push(sql);return Reflect.apply(method,target,args);};
    }});
  }};
  const owner='demo/shop',id='plugin:'+owner+'#story';
  const standard:Preset={specVersion:'1.1',id:'narrative',name:'story',useWorld:true,plugins:[],instructions:[],context:{maxContextTokens:1000,maxOutputTokens:200}};
  let scans=0;
  const p=createPresets(tracked,{standard,referenceCount:()=>0,defaultId:()=>standard.id,
    packageAgent(pluginId,local){
      scans++;
      return {definition:{...standard,id:pluginId+'#'+local,useWorld:false},revision:'rev'};
    }});
  p.ensure();
  for(const revision of [1,2]){
    statements.length=0;
    p.install({...standard,id,plugins:[owner]},owner);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/INSERT INTO agent_definitions.*ON CONFLICT/);
    expect(p.details(id).revision).toBe(revision);
  }
  statements.length=scans=0;
  expect(p.resolve(id).plugins).toEqual([owner]);
  expect(scans).toBe(0);
  expect(statements).toHaveLength(1);
  statements.length=scans=0;
  const page=p.options({limit:1});
  expect(scans).toBe(0);
  expect(page.hasMore).toBe(true);
  expect(page.items[0]).not.toHaveProperty('plugins');
  expect(statements[0]).toMatch(/LIMIT \?/);
  expect(statements[0]).not.toMatch(/instructions|SELECT document/);
  const edited=p.details(id);
  db.exec("CREATE TRIGGER fail_sync BEFORE UPDATE ON agent_definitions BEGIN SELECT RAISE(FAIL,'WRITE_ERROR'); END");
  expect(p.resolve(id)).toMatchObject({id,useWorld:true,plugins:[owner]});
  expect(p.lookup(owner+'#story')).toMatchObject({revision:'rev',definition:{id:owner+'#story',useWorld:false,plugins:[]}});
  expect(scans).toBe(1);
  expect(p.details(id)).toEqual(edited);
  expect(p.details(id)).not.toHaveProperty('requiredProviders');
  expect(p.resolve(standard.id).plugins).toEqual([]);
  expect(()=>p.requireAvailable(owner+'#story')).toThrow('PRESET_MISSING');
});
