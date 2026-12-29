import {expect,it} from 'vitest';
import {parseCard} from './card.js';

const data={
  id:'example',name:'Example',publication:{authors:[{name:'A'}],release:{version:'1.0.0',publishedAt:'2026-01-01T00:00:00Z',notes:''}},
  characters:[{id:'player',name:'User',userSelectable:true}],
  openings:[{id:'start',name:'Start',content:'hello'}],
};
it('requires the current declaration and rejects mixed fields and obsolete modes',()=>{
  const current={specVersion:'1.0',data};
  expect(parseCard(current)).toEqual(current);
  expect(()=>parseCard({...current,data:{...data,lorebook:{entries:[]}}})).toThrow('$.data.lorebook');
  for(const raw of [{spec_version:'0.9',data},{...current,spec_version:'0.9'},{...current,specVersion:1},
    {...current,specVersion:'01.0'},{...current,data:{...data,extensions:{cover_mosaic_enabled:true}}},
    {...current,data:{...data,characters:[{...data.characters[0],user_selectable:true}]}},
    {...current,data:{...data,characters:[{...data.characters[0],load:{mode:'on_demand'}}]}}]){
    expect(()=>parseCard(raw)).toThrow('INVALID_WORLD_CARD');
  }
  for(const specVersion of ['0.8','0.9','1.1','1.2']){
    expect(()=>parseCard({specVersion,data})).toThrow('WORLD_SPEC_UNSUPPORTED');
  }
  let deep:unknown={};
  for(let i=0;i<5000;i++)deep=[deep];
  expect(()=>parseCard({...current,deep})).toThrow('maximum depth');
});

it('links resources to playable characters and NPCs without changing opening eligibility',()=>{
  const item={id:'duo',asset:'sr-asset://assets/duo.png',prompt:'Two friends'};
  const parse=(fields:object,opening=data.openings[0]!)=>parseCard({specVersion:'1.0',data:{
    ...data,characters:[...data.characters,{id:'npc',name:'Friend'}],openings:[opening],
    resources:[{type:'sprite',items:[{...item,...fields}]}],
  }}).data.resources![0]!.items[0];
  expect(parse({})).toStrictEqual(item);
  const metadata={'example/styles':{variants:['happy',false,null,0],custom_key:'x'}};
  const special=JSON.parse('{"__proto__":{"ok":true},"constructor":false,"nested":{"prototype":0}}');
  expect(parse({metadata:special})!.metadata).toStrictEqual(special);
  expect(parse({metadata})).toStrictEqual({...item,metadata});
  expect(parse({characterIds:['npc']})).toStrictEqual({...item,characterIds:['npc']});
  expect(parse({characterIds:['player','npc'],metadata})).toStrictEqual({...item,characterIds:['player','npc'],metadata});
  const opening={...data.openings[0]!,userCharacterIds:['npc']};
  expect(()=>parse({},opening)).toThrow('$.data.openings[0].userCharacterIds[0]');
  const path='$.data.resources[0].items[0].';
  const characterIds=['npc','npc','missing'];
  expect(parse({characterIds})).toEqual({...item,characterIds});
  expect(()=>parse({characterIds:['npc',' ']})).toThrow(path+'characterIds[1]');
  for(const characterIds of [[],null,'npc'])expect(()=>parse({characterIds})).toThrow(path+'characterIds');
  for(const metadata of [null,[],true,'x',42,{nested:[Infinity]}])expect(()=>parse({metadata})).toThrow(path+'metadata');
  for(const asset of ['file:///tmp/local','sr-asset://assets/../private','sr-asset://components/Demo.tsx']){
    expect(()=>parse({asset})).toThrow(path+'asset');
  }
  expect(()=>parse({prompt:''})).toThrow(path+'prompt');
  expect(()=>parse({emotion:'happy'})).toThrow(path+'emotion');
});
