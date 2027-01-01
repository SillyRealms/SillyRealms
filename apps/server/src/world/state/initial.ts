import {validateStateSchema,type StateSchema,type StoredScope} from './schema/definition.js';
export function initial(schema:StateSchema={},scope:StoredScope){
  validateStateSchema(schema);
  return Object.fromEntries((schema[scope]??[]).map(d=>[d.id,structuredClone(d.value)]));
}
