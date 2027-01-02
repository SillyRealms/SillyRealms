import {z} from 'zod';
import {parsePreset,type Preset} from './definition.js';

const template=z.strictObject({
  id:z.literal('narrative-template'),version:z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  specVersion:z.literal('1.1'),instructions:z.array(z.unknown()),context:z.unknown(),useWorld:z.boolean(),plugins:z.unknown(),
});
export function narrativeTemplate(input:unknown){
  const {id,version,...body}=template.parse(input);
  return {id,version,standard:parsePreset({...body,id:'narrative',name:'标准叙事'})};
}

export function draftFrom(standard:Preset):Omit<Preset,'id'|'name'>{
  const {specVersion,instructions,context,useWorld}=standard;
  return structuredClone({specVersion,instructions,context,useWorld,plugins:[]});
}
