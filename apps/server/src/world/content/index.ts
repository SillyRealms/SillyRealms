import {assetDirectory} from '../../infra/files/asset-directory.js';
import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream,writeFileSync} from 'node:fs';
import {mkdir,readFile} from 'node:fs/promises';
export {worldUI} from './stage-ui.js';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable,Transform} from 'node:stream';
import {listPackageDirectory,resolvePackagePath} from './files.js';
import {readImportPackage,writeWorldPackageArchive} from './archive.js';
import {readComponents,readStyle,validateAssets} from './assets.js';
import {parseCardBytes,type WorldCard,type Content} from './card.js';
import {publications,type Installation} from './publication.js';

export type Input={format:'zip'|'json';bytes:Uint8Array|Readable};
export type Stage=Awaited<ReturnType<ReturnType<typeof createFiles>['prepare']>>;
export {parseCard,parseCardBytes} from './card.js';
export {WorldError} from './error.js';

function localManifest(root:string,id:string,card:WorldCard){
  if(card.data.id===id)return;
  const copy=structuredClone(card);
  copy.data.id=id;
  delete copy.data.publication.updateUrl;
  writeFileSync(join(root,'world.json'),JSON.stringify(copy)+'\n');
}

export function createFiles(base:string) {
  const {versionRoot,temporary,recover}=publications(base);
  async function prepare(input:Input,signal?:AbortSignal){
    const {format}=input;
    if(format!=='zip'&&format!=='json')throw Error('INVALID_WORLD_FORMAT');
    signal?.throwIfAborted();
    const temp=await temporary();
    const root=join(temp.root,'next'),source=join(temp.root,'input');
    const digest=createHash('sha256');
    let size=0;
    try {
      await mkdir(root);
      const stream=input.bytes instanceof Uint8Array?Readable.from([input.bytes]):input.bytes;
      await pipeline(stream,new Transform({transform(chunk:Buffer,_,done){size+=chunk.length;digest.update(chunk);done(null,chunk);}}),
        createWriteStream(source,{flags:'wx'}),{signal});
      const card=await readImportPackage({root,source,format},signal);
      const hash=digest.digest('hex');
      signal?.throwIfAborted();
      function publish<T>(id:string,before:Installation|undefined,commit:()=>T) {
        signal?.throwIfAborted();
        localManifest(root,id,card);
        return temp.publish('install',id,card.data.publication.release.version,before,commit);
      }
      return {card,hash,size,publish,dispose:temp.dispose};
    }catch(error){await temp.dispose();throw error;}
  }
  const current=({id,version}:Installation)=>versionRoot(id,version);
  const resolve=(target:Installation,path:string)=>resolvePackagePath(current(target),path);
  async function inspect(root:string,author=false){
    const names=await listPackageDirectory(root,author);
    const lookup=(name:string)=>resolvePackagePath(root,name);
    const data=parseCardBytes(await readFile((await lookup('world.json')).path));
    await validateAssets(data,lookup);
    return {names,data,lookup};
  }
  async function pack(root:string,target?:Installation) {
    const {names,data,lookup}=await inspect(root,!target);
    if(target&&(data.data.id!==target.id||data.data.publication.release.version!==target.version))
      throw Error('WORLD_DIRECTORY_CONFLICT');
    const temp=await temporary();
    try {
      const path=await writeWorldPackageArchive(temp.root,names,lookup);
      return {path,dispose:temp.dispose};
    }catch(error){await temp.dispose();throw error;}
  }

  return {prepare,resolve,recover,assets:(target:Installation)=>assetDirectory(current(target)),
    export:(target:Installation)=>pack(current(target),target),
    async author(root:string,signal?:AbortSignal){
      const output=await pack(root);
      try{return await prepare({format:'zip',bytes:createReadStream(output.path)},signal);}finally{await output.dispose();}
    },
    style:(target:Installation,uri:string)=>readStyle(uri,path=>resolve(target,path)),
    components:(target:Installation,ui:Content['ui']|null,ids:readonly string[])=>readComponents(ui?.components??[],ids,path=>resolve(target,path)),
    async remove(target:Installation,prepareDelete:()=>()=>void){
      const temp=await temporary();
      try{
        const commit=prepareDelete();
        temp.publish('delete',target.id,target.version,target,commit);
      }catch(error){
        await temp.dispose();
        throw error;
      }
      try{await temp.dispose();}catch{throw Error('WORLD_FILES_CLEANUP_FAILED');}
    },
  };
}
export type Files=ReturnType<typeof createFiles>;
export {WORLD_CARD_VERSION,supportsWorldCard} from './world-card-version.js';
