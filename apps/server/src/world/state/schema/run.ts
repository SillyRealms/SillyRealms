import {StateValidationError,validateStateValue,type StateDefinition,type Json} from './definition.js';

export const runNamespace='world',runKey='state';
export type Values=Record<string,Json>;

// Values are complete roots, including JSON values. Never merge their nested properties.
export function openingValues(fields:readonly StateDefinition[]=[],overrides:Values={}):Values{
  const ids=new Set(fields.map(field=>field.id));
  for(const id of Object.keys(overrides)){
    if(!ids.has(id))throw new StateValidationError('STATE_NOT_FOUND','run',id);
  }
  return Object.fromEntries(fields.map(field=>{
    const value=Object.hasOwn(overrides,field.id)?overrides[field.id]!:field.value;
    validateStateValue(field,value,field.id,'run');
    return [field.id,structuredClone(value)];
  }));
}

export function snapshot(raw:unknown,fields:readonly StateDefinition[]):Values{
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==1||!Object.hasOwn(raw,'values'))
    throw new StateValidationError('INVALID_STATE','run');
  const values=(raw as {values:unknown}).values;
  if(!values||typeof values!=='object'||Array.isArray(values))throw new StateValidationError('INVALID_STATE','run');
  if(Object.keys(values).length!==fields.length)throw new StateValidationError('STATE_SCHEMA_MISMATCH','run');
  for(const field of fields){
    if(!Object.hasOwn(values,field.id))throw new StateValidationError('STATE_NOT_FOUND','run',field.id);
    validateStateValue(field,(values as Values)[field.id],field.id,'run');
  }
  return values as Values;
}
