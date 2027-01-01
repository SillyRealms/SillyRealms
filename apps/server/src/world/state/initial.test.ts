import {expect,it} from 'vitest';
import {initial} from './initial.js';
import type {StateDefinition} from './schema/definition.js';
import {snapshot} from './schema/run.js';

const fields:StateDefinition[]=[
  {id:'gold',type:'number',description:'coins',value:100,min:0,max:200},
  {id:'energy',type:'number',description:'energy',value:10},
  {id:'bag',type:'json',description:'bag',value:{items:['book']}},
];

it.each(['session','global'] as const)('initializes only the selected %s roots without sharing author values',scope=>{
  const schema={[scope]:fields,run:[{...fields[0]!,id:'runOnly'}]};
  const actual=initial(schema,scope);
  expect(actual).toEqual({gold:100,energy:10,bag:{items:['book']}});
  expect(actual.bag).not.toBe(fields[2]!.value);
  expect(initial({run:fields},scope)).toEqual({});
});

it('requires complete, valid run snapshots and preserves explicit null values',()=>{
  const values={gold:0,energy:10,bag:null};
  expect(snapshot({values},fields)).toEqual(values);
  for(const overrides of [{'bag.items':[]},{gold:-1},{gold:201},{gold:'0'},JSON.parse('{"__proto__":null}')])
    expect(()=>snapshot({values:{...values,...overrides}},fields)).toThrow();
  expect(()=>snapshot({values:{gold:0}},fields)).toThrow();
});
