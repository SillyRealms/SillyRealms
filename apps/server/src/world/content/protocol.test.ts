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
  for(const raw of [{spec_version:'0.9',data},{...current,spec_version:'0.9'},{...current,specVersion:1},
    {...current,specVersion:'01.0'},{...current,data:{...data,extensions:{cover_mosaic_enabled:true}}},
    {...current,data:{...data,characters:[{...data.characters[0],user_selectable:true}]}},
    {...current,data:{...data,characters:[{...data.characters[0],load:{mode:'on_demand'}}]}}]){
    expect(()=>parseCard(raw)).toThrow('INVALID_WORLD_CARD');
  }
  for(const specVersion of ['0.8','0.9','1.1']){
    expect(()=>parseCard({specVersion,data})).toThrow('WORLD_SPEC_UNSUPPORTED');
  }
  let deep:unknown={};
  for(let i=0;i<5000;i++)deep=[deep];
  expect(()=>parseCard({...current,deep})).toThrow('maximum depth');
});
