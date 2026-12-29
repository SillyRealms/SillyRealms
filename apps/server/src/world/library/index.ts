import {validatePackagePath} from '../../infra/files/package-path.js';
import {z} from 'zod';
import type {WorldStore} from '../store/index.js';
import {createFiles} from '../content/index.js';
import {installer,type Check} from './install.js';
import {download,type Download} from './download.js';
import {versions} from './versions.js';
export {ImportConfirmation} from './install.js';

const label=z.string().trim().min(1);
const change=z.strictObject({expectedRevision:z.int().positive(),name:label.optional(),tags:z.array(label).optional(),coverMosaicEnabled:z.boolean().optional()})
  .refine(v=>Object.keys(v).length>1);
const where=z.strictObject({limit:z.int().min(1).max(200).default(50),q:z.string().optional(),tags:z.array(label).default([]),cursor:z.string().optional()});
const position=z.strictObject({createdAt:z.int(),id:label});
export function createLibrary(store:WorldStore,root:string,check:Check,fetcher:Download=download,onManual?:(id:string)=>void,changed?:(id:string)=>void){
  const files=createFiles(root),install=installer(store,files,check,onManual,changed);
  const {worlds,tags,transaction}=store;
  const labels=()=>tags.list();
  function page(input:z.input<typeof where>={}){
    const {q,tags,limit,cursor}=where.parse(input);
    const before=cursor?position.parse(JSON.parse(Buffer.from(cursor,'base64url').toString())):undefined;
    const items=worlds.page({q,tags:[...new Set(tags)],limit:limit+1,before});
    const hasMore=items.length>limit;
    if(hasMore)items.pop();
    const last=items.at(-1);
    return {items,hasMore,nextCursor:hasMore&&last?Buffer.from(JSON.stringify({id:last.id,createdAt:last.createdAt})).toString('base64url'):null};
  }
  function patch(id:string,input:z.input<typeof change>){
    const update=change.parse(input);
    return transaction(()=>worlds.patch(id,update.expectedRevision,update.name??worlds.get(id).name,update.coverMosaicEnabled,update.tags),()=>changed?.(id));
  }
  function changeTag(name:string,next?:string){
    transaction(()=>tags.change(name,next),ids=>{for(const id of ids)changed?.(id);});
  }
  return {page,patch,get:worlds.get,details:(id:string)=>{
    const {data,sourceId,specVersion}=worlds.content(id);
    return {...worlds.get(id),...data,sourceId,specVersion};
  },
    tags:{list:labels,move:(names:string[])=>transaction(()=>tags.move(z.array(label).parse(names))),
      rename:(name:string,next:string)=>changeTag(label.parse(name),label.parse(next)),
      remove:(name:string)=>changeTag(label.parse(name))},
    hasCandidate:install.hasCandidate,import:install.import,author:install.author,builtin:install.builtin,versions:versions(store,files,install,fetcher),
    initializeFiles:()=>files.recover(worlds.findInstall),
    assetSource(id:string){
      const target=worlds.installed(id);
      return {id,version:target.version,revision:target.createdAt+':'+target.revision,...files.assets(target)};
    },
    async asset(id:string,path:string){
      const target=worlds.installed(id);
      const file=await files.resolve(target,validatePackagePath(path,'assets'));
      worlds.verify(target);
      return {...file,verify:()=>worlds.verify(target)};
    },
    async export(id:string){
      const target=worlds.installed(id),name=worlds.get(id).name;
      const output=await files.export(target);
      try{worlds.verify(target);return {...output,name};}
      catch(error){await output.dispose();throw error;}
    },
    removeFiles:files.remove};
}
