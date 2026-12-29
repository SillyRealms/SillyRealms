import {validateStateSchema,type StateSchema,type StateScope} from './schema/definition.js';
export function initial(schema:StateSchema={},scope:StateScope){
  validateStateSchema(schema);
  return Object.fromEntries((schema[scope]??[]).map(d=>[d.id,structuredClone(d.value)]));
}
