import {execFileSync} from 'node:child_process';
import {createThreads} from '@sillyrealms/server/testing';
import {expect,it,vi} from 'vitest';
import {setup} from './fixtures/world-capabilities/index.js';
import {choice,json,runCard} from './fixtures/world.js';

it('projects only the latest saved row with a bounded result over a long sparse thread',async()=>{
  const {db,root,thread,library,saves,worldProvider,read}=await setup();
  const card=runCard();
  await library.import(json(card));
  const target={...saves.create(choice),threadId:'main'};
  const binding=read.binding(target.sessionId)!;
  const opening=thread.tip(target)!;
  const value={values:Object.fromEntries(card.data.state.run.map(field=>[field.id,field.value]))};
  const queries:{sql:string;args:unknown[];rows:number;bytes:number;ms:number}[]=[];
  const traced=createThreads({...db,prepare(sql){
    const statement=db.prepare(sql);
    if(!sql.includes('JOIN run_data d'))return statement;
    const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all().map(r=>String(r.detail)).join(' ');
    expect(plan).toContain('runs_page');
    expect(plan).toContain('SEARCH d USING PRIMARY KEY (run_id=? AND namespace=? AND key=?)');
    expect(plan).not.toMatch(/SCAN |TEMP B-TREE/);
    return new Proxy(statement,{get(stmt,field){
      if(field!=='all')return Reflect.get(stmt,field);
      return (...args:Parameters<typeof stmt.all>)=>{
        const start=performance.now();
        const result=stmt.all(...args);
        const ms=performance.now()-start;
        queries.push({sql,args,rows:result.length,bytes:Buffer.byteLength(JSON.stringify(result)),ms});
        return result;
      };
    }});
  }});
  const signal=new AbortController().signal;
  async function measure(label:string,expected:number){
    const history=traced.history(target);
    const reader=history.runData('world');
    const page=vi.spyOn(reader,'page');
    const prior=queries.length;
    const provider=await worldProvider({...target,instructions:[],binding,input:'go',languageName:'中文',signal,
      paths:[['state','run'],['state','run','money']],history:history.reader,
      runData:namespace=>{expect(namespace).toBe('world');return reader;}});
    expect(provider.variables).toBeDefined();
    expect(page).toHaveBeenCalledExactlyOnceWith({key:'state',limit:1});
    expect(page.mock.results[0]?.value.items).toHaveLength(Math.min(expected,1));
    expect(queries).toHaveLength(prior+1);
    const {sql,args,rows,bytes,ms}=queries.at(-1)!;
    expect(args.at(-1)).toBe(2);
    expect(rows).toBe(expected);
    expect(bytes).toBeLessThan(1024);
    if(process.env.SR_SQL_STEPS){
      const steps=execFileSync('python3',['-c',`
import json,sqlite3,sys
db=sqlite3.connect('file:'+sys.argv[1]+'/probe.sqlite?mode=ro',uri=True)
count=0
def tick():
 global count
 count+=1
 return 0
db.set_progress_handler(tick,1)
q=json.load(sys.stdin)
db.execute(q['sql'],q['args']).fetchall()
print(count)
`,root],{input:JSON.stringify({sql,args}),encoding:'utf8'});
      console.log('World RunData',label,{rows,bytes,ms,vmSteps:Number(steps)});
    }
  }
  await measure('empty opening',0);
  thread.runData(target,opening.runId,'world').set('state',value);
  await measure('explicit opening value',1);
  const count=4096;
  const insertRun=db.prepare(`INSERT INTO runs(id,session_id,thread_id,agent_id,status,usage,created_at,finished_at)
    SELECT ?,session_id,thread_id,agent_id,status,usage,created_at,finished_at FROM runs WHERE id=?`);
  const insertEntry=db.prepare(`INSERT INTO entries(id,session_id,thread_id,run_id,seq,parent_id,type,role,status,timestamp,payload,created_at,updated_at)
    SELECT ?,session_id,thread_id,?,?,?,type,role,status,timestamp,payload,created_at,updated_at FROM entries WHERE id=?`);
  db.transaction(()=>{
    for(let i=1;i<=count;i++){
      insertRun.run('r'+i,opening.runId);
      insertEntry.run('e'+i,'r'+i,i+1,i===1?opening.entryId:'e'+(i-1),opening.entryId);
    }
  });
  await measure('opening only after long gap',1);
  thread.runData(target,opening.runId,'world').delete('state');
  await measure('no value',0);
  thread.runData(target,'r1','world').set('state',value);
  thread.runData(target,'r2','world').set('state',value);
  await measure('two values followed by long gap',2);
  for(const i of [count-1,count])thread.runData(target,'r'+i,'world').set('state',value);
  await measure('two recent values',2);
});
