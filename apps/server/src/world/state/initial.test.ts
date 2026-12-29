import {expect,it} from 'vitest';
import {initial} from './initial.js';
import type {StateDefinition} from './schema/definition.js';
import {openingValues,snapshot} from './schema/run.js';

const fields:StateDefinition[]=[
  {id:'gold',type:'number',description:'coins',value:100,min:0,max:200},
  {id:'energy',type:'number',description:'energy',value:10},
  {id:'bag',type:'json',description:'bag',value:{items:['book']}},
];

it('applies an opening to isolated roots and preserves the author definitions',()=>{
  const overrides={gold:0,bag:{items:['pen']}};
  const actual=openingValues(fields,overrides);
  overrides.bag.items.push('key');
  expect(actual).toEqual({gold:0,energy:10,bag:{items:['pen']}});
  expect(openingValues(fields,{bag:null}).bag).toBeNull();
  expect(openingValues(fields)).toEqual({gold:100,energy:10,bag:{items:['book']}});
  expect(initial({session:fields},'session')).toEqual(openingValues(fields));
  expect(snapshot({values:actual},fields)).toEqual(actual);
  expect(openingValues()).toEqual({});
});

it('rejects unknown keys, partial stored values and invalid opening data',()=>{
  for(const overrides of [{'bag.items':[]},{gold:-1},{gold:201},{gold:'0'},JSON.parse('{"__proto__":null}')])
    expect(()=>openingValues(fields,overrides)).toThrow();
  expect(()=>snapshot({values:{gold:0}},fields)).toThrow();
});
