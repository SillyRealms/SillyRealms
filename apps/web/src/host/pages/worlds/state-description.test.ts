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
  expect(openingValues(schema,{money:0})).toEqual([{id:'money',value:0},{id:'energy',value:10}]);
  expect(openingValues(schema)[0]?.value).toBe(100);
  expect(()=>openingValues(schema,{money:-1})).toThrow('STATE_OUT_OF_RANGE');
  expect(()=>openingValues(schema,{'money.foo':0})).toThrow('STATE_SCHEMA_MISMATCH');
});
