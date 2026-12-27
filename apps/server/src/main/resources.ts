import {z} from 'zod';
import {preinstalledPlugin} from '../platform/plugins/index.js';
export {narrativeTemplate} from '../platform/presets/index.js';
export {checkThemePackage} from '../platform/appearance/index.js';

const segment=z.string().min(1).regex(/^[^./\\\0][^/\\\0]*$/);
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const archive=z.object({id:segment,file:segment,version:z.string().min(1),sha256:hash});
export const resourceIndex=z.strictObject({
  schemaVersion:z.literal(1),
  template:archive,
  themes:z.array(archive.extend({id:z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),defaultFor:z.enum(['dark','light']).optional(),
    files:z.strictObject({'manifest.json':hash,'theme.css':hash,'reading.css':hash.optional()})})),
  worlds:z.array(archive.extend({name:z.string().min(1)})),
  plugins:z.array(z.object({id:z.string().min(1),version:z.string().min(1),file:segment})).default([]),
  preinstalledPlugins:z.array(preinstalledPlugin),
}).superRefine((m,c)=>{
  const unique=(entries:{id:string}[],message:string)=>{
    if(new Set(entries.map(e=>e.id)).size!==entries.length)c.addIssue({code:'custom',message});
  };
  unique(m.themes,'THEME_ID_CONFLICT');
  unique(m.worlds,'WORLD_ID_CONFLICT');
  unique([...m.plugins,...m.preinstalledPlugins],'PLUGIN_ID_CONFLICT');
  for(const mode of ['dark','light']){
    if(m.themes.filter(t=>t.defaultFor===mode).length!==1)c.addIssue({code:'custom',message:'Invalid default '+mode});
  }
});
