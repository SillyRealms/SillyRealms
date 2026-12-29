import {expect, it} from 'vitest';
import {describeWorldState,openingValues} from './state-description.js';
import {validateStateSchema} from './state-validation.js';

const money = {id: 'money', type: 'number', value: 0, description: '余额', rules: {money: '成交时扣款'}} as const;

it('groups run fields independently and describes both scalar and nested rules', () => {
  const groups = describeWorldState({global: [money], session: [money], run: [
    money, {id: 'inventory', type: 'json', value: [], description: '库存', rules: {'inventory[].count': '剩余数量'}},
  ]});
  expect(groups.map(group => group.scope)).toEqual(['global', 'session', 'run']);
  expect(groups[2]?.nodes).toMatchObject([
    {path: 'money', description: '余额', rootRule: '成交时扣款'},
    {path: 'inventory', children: [{path: 'inventory[]', children: [{path: 'inventory[].count', description: '剩余数量'}]}]},
  ]);
});

it('rejects invalid run fields and unknown state scopes', () => {
  expect(() => describeWorldState({run: [money, money]})).toThrow('STATE_SCHEMA_MISMATCH');
  expect(() => validateStateSchema({unknown: [money]})).toThrow('INVALID_STATE');
});

it('shows opening overrides without changing roots or defaults',()=>{
  const schema={run:[{...money,value:100,min:0},{...money,id:'energy',value:10}]};
  expect(openingValues(schema,{money:0})).toMatchObject([
    {key:'money',value:0,type:'number',description:'余额',rootRule:'成交时扣款'},
    {key:'energy',value:10},
  ]);
  expect(openingValues(schema)[0]?.value).toBe(100);
  expect(()=>openingValues(schema,{money:-1})).toThrow('STATE_OUT_OF_RANGE');
  expect(()=>openingValues(schema,{'money.foo':0})).toThrow('STATE_SCHEMA_MISMATCH');
});

it('browses actual items of an opening override with the matching wildcard rules', () => {
  const [bag] = openingValues({run: [{
    id: 'bag', type: 'json', value: [{old: true}], description: '背包',
    rules: {'bag[].count': '数量', 'bag[].future': '尚未获得'},
  }]}, {bag: [{count: 0}, {count: 3}, null, false, '', [], {}]});
  expect(bag?.count).toBe(7);
  expect(bag?.children(1)).toHaveLength(1);
  const items = bag!.children(7);
  expect(items[1]?.children(5)).toMatchObject([
    {key: 'count', path: 'bag[1].count', value: 3, description: '数量', type: 'number'},
  ]);
  expect(items.slice(2).map(node => node.value)).toEqual([null, false, '', [], {}]);
});
