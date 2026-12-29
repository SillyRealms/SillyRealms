import {it,expect,vi} from 'vitest';
import type {Scope} from '../../platform/agent/capabilities.js';
import type {Material} from '../store/index.js';
import {match,mention} from './mention.js';
import {reader} from './read-materials.js';
import {fields} from './variables.js';

const provider={providerType:'world' as const,providerId:'demo'};
const entry:Material={kind:'character',name:'A',id:'x',
  load:{mode:'onMention',keywordLogic:'all',keywords:['Test','here'],excludeKeywords:['blocked']}};
const lore:Material & {prompt:string}={kind:'lorebook',id:'x',name:'Library',prompt:'text',load:{mode:'onDemand',description:'Hint'}};
const signal=new AbortController().signal;
function scope(texts:string[]){
  const recent=vi.fn(()=>texts.map((content,i)=>({role:'assistant' as const,content,runId:'r',entryId:String(i),timestamp:1})));
  const history={recent,seen:vi.fn(()=>false),successfulReferences:vi.fn(()=>new Set<string>()),
    page:vi.fn(()=>{throw Error('unexpected');}),run(){throw Error('unexpected');}};
  const value:Scope={signal,executionId:'e',mode:'run',input:'here',history,
    definition:{id:'a',name:'a'},model:{id:'m',reasoning:false,contextWindow:1,maxTokens:1}};
  return {value,history,recent,select:(entries:Material[]= [entry])=>match(entries,value.input,history,provider)};
}
const render=async(ids:readonly string[])=>ids.map(id=>id);
it('checks per-message matches with all and exclusions and avoids history work on misses',async()=>{
  for(const messages of [['Te','st'],['test'],['blocked','Test']]){
    const {value,recent,history,select}=scope(messages);
    expect(await mention(select())(value,render)).toEqual([]);
    expect(recent).toHaveBeenCalledExactlyOnceWith(2);
    expect(history.seen).not.toHaveBeenCalled();
    expect(history.successfulReferences).not.toHaveBeenCalled();
  }
  const {value,recent,select}=scope(['Test']);
  expect(await mention(select([]))(value,render)).toEqual([]);
  expect(recent).not.toHaveBeenCalled();
  expect(await mention(select([entry,entry]))(value,render)).toHaveLength(1);
  expect(await mention(select())(value,async()=>[' '])).toEqual([]);
});
it('reports configured keywords in order even when only the first one matches',async()=>{
  const material={...entry,load:{...entry.load!,keywordLogic:'any' as const,keywords:['here','absent']}};
  const {value,history,recent,select}=scope([]);
  expect(await mention(select([material]))(value,render)).toEqual([{
    key:'character:x',title:'A',detail:'here、absent',dedup:true,retention:'history',
    content:'<material kind="character" id="x">\n【角色 · A】\ncharacter:x\n</material>',
  }]);
  expect(recent).toHaveBeenCalledExactlyOnceWith(2);
  expect(history.successfulReferences).toHaveBeenCalledExactlyOnceWith(provider,['character:x']);
  expect(history.page).not.toHaveBeenCalled();
});
it('suppresses only the bound provider and material key, skipping renders and full history reads',async()=>{
  const {history,select,value}=scope(['Test']);
  history.seen.mockReturnValueOnce(true);
  const render=vi.fn(async()=>[]);
  expect(await mention(select())(value,render)).toEqual([]);
  expect(history.seen).toHaveBeenCalledWith(provider,'character:x');
  expect(history.successfulReferences).not.toHaveBeenCalled();
  history.successfulReferences.mockReturnValueOnce(new Set(['character:x']));
  expect(await mention(select())(value,render)).toEqual([]);
  expect(render).not.toHaveBeenCalled();
  expect(history.page).not.toHaveBeenCalled();
});
it('validates against the actual catalog, rejects invented results and propagates abort',async()=>{
  const tool=reader([lore],provider)[0]!;
  const args={ids:['x','missing']};
  const result=await tool.execute(args,signal,'c');
  tool.validateResult!(result,args);
  expect(()=>tool.validateResult!({...result,references:[]},args)).toThrow();
  expect(()=>tool.validateResult!(result,{ids:['missing','x']})).toThrow();
  expect(()=>tool.execute(args,AbortSignal.abort(),'c')).toThrow();
  expect(()=>tool.execute({...args,extra:1},signal,'c')).toThrow();
});
it('projects field metadata, preserving missing, null, false and zero',()=>{
  const definitions=['a','b','c','d'].map(id=>({type:'json' as const,id,description:'{{user.name}}',rules:{[id]:'{{user.name}}'},value:null}));
  const result=fields(definitions,{a:null,b:false,c:0},()=> 'Alice');
  expect(result.map(r=>r.value)).toEqual([null,false,0,undefined]);
  expect(result[3]).not.toHaveProperty('value');
  expect(result[0]).toMatchObject({description:'Alice',rules:{a:'Alice'}});
});
it('omits an empty catalog and scopes concurrent replies to requested IDs of both kinds',async()=>{
  expect(reader([],provider)).toEqual([]);
  const tool=reader([lore,{...lore,id:'y',kind:'character',prompt:'<%= unrendered %>'}],provider)[0]!;
  const result=await Promise.all([['x'],['y','missing'],['missing']].map(async(ids,i)=>{
    const reply=await tool.execute({ids},signal,'c'+i);
    tool.validateResult!(reply,{ids});
    return reply;
  }));
  expect(result.map(r=>r.references)).toEqual([[{...provider,refId:'lorebook:x'}],[{...provider,refId:'character:y'}],[]]);
  expect(result[1]?.text).toContain('<%= unrendered %>');
  expect(result[0]?.text).not.toContain('unrendered');
  expect(result[2]?.text).toContain('unavailable');
});
