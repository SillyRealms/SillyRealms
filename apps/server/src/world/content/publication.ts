import {lstatSync,mkdirSync,readFileSync,renameSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {z} from 'zod';
import {isReleaseVersion} from './release-version.js';

const idSchema=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,127}$/);
const versionSchema=z.string().refine(isReleaseVersion);
const location=z.strictObject({id:idSchema,version:versionSchema,revision:z.int().positive(),createdAt:z.int()});
export type Installation=z.infer<typeof location>;
const operation=z.strictObject({
  kind:z.enum(['install','delete','migrate']),id:idSchema,version:versionSchema,
  before:location.optional(),hadTarget:z.boolean(),
});
type Operation=z.infer<typeof operation>;

export function directory(path:string){
  const stat=lstatSync(path,{throwIfNoEntry:false});
  if(stat&&!stat.isDirectory())throw Error('INVALID_WORLD_DIRECTORY');
  return !!stat;
}

export function publications(base:string){
  const folder=join(base,'worlds');
  function installation(id:string){
    if(!idSchema.safeParse(id).success)throw Error('INVALID_WORLD_ID');
    directory(folder);
    const root=join(folder,id);
    directory(root);
    return root;
  }
  function versionRoot(id:string,version:string){
    if(!isReleaseVersion(version))throw Error('INVALID_WORLD_VERSION');
    const path=join(installation(id),version);
    directory(path);
    return path;
  }
  function target(op:Operation){
    return op.kind==='install'?versionRoot(op.id,op.version):installation(op.id);
  }

  // Moving a directory back to its staging name also makes interrupted rollback repeatable.
  function rollback(work:string,op:Operation){
    const dest=target(op),old=join(work,'old'),next=join(work,'next');
    if(op.kind!=='delete'&&!directory(next)){
      if(!directory(dest)||op.hadTarget&&!directory(old))throw Error('WORLD_RESTORE_FAILED');
      renameSync(dest,next);
    }
    if(directory(old)){
      if(!op.hadTarget||directory(dest))throw Error('WORLD_RESTORE_FAILED');
      renameSync(old,dest);
    }
    if(directory(dest)!==op.hadTarget)throw Error('WORLD_RESTORE_FAILED');
    if(!op.before){
      const root=installation(op.id);
      if(directory(root))rmdirSync(root);
    }
  }
  function finish(work:string,op:Operation){
    // Keep an offline copy of the old layout, outside the served worlds tree.
    if(op.kind==='migrate'&&directory(join(work,'old'))){
      const suffix=basename(work).slice('.world-work-'.length);
      const backup=join(base,'.world-backup-'+op.id+'-'+suffix);
      if(directory(backup))throw Error('WORLD_DIRECTORY_CONFLICT');
      renameSync(join(work,'old'),backup);
    }
    unlinkSync(join(work,'switch.json'));
  }
  async function temporary(){
    if(!directory(folder))mkdirSync(folder);
    const root=await mkdtemp(join(base,'.world-work-'));
    const marker=join(root,'switch.json');
    async function dispose(){
      if(!lstatSync(marker,{throwIfNoEntry:false}))await rm(root,{recursive:true,force:true});
    }
    // No await between the first rename and the SQLite commit or restoration.
    function publish<T>(kind:Operation['kind'],id:string,version:string,before:Installation|undefined,commit:()=>T){
      const dest=kind==='install'?versionRoot(id,version):installation(id);
      const hadTarget=directory(dest);
      if(directory(installation(id))!==!!before||before&&before.id!==id)throw Error('WORLD_DIRECTORY_CONFLICT');
      if(kind==='install'&&hadTarget)checkManifest(dest,id,version);
      const op:Operation={kind,id,version,before,hadTarget};
      const draft=join(root,'draft');
      writeFileSync(draft,JSON.stringify(op),{flag:'wx',flush:true});
      renameSync(draft,marker);
      let result:T;
      try{
        if(!before)mkdirSync(installation(id));
        if(hadTarget)renameSync(dest,join(root,'old'));
        if(kind!=='delete')renameSync(join(root,'next'),dest);
        result=commit();
      }catch(error){
        try{rollback(root,op);unlinkSync(marker);}
        catch(restore){throw new AggregateError([error,restore],'WORLD_RESTORE_FAILED '+root);}
        throw error;
      }
      finish(root,op);
      return result;
    }
    return {root,dispose,publish};
  }
  async function recover(find:(id:string)=>Installation|undefined){
    for(const name of await readdir(base)){
      if(!/^\.world-work-[a-zA-Z0-9]{6}$/.test(name))continue;
      const work=join(base,name),marker=join(work,'switch.json');
      if(!directory(work))continue;
      const stat=lstatSync(marker,{throwIfNoEntry:false});
      if(stat){
        if(!stat.isFile())throw Error('WORLD_RESTORE_FAILED');
        const op=operation.parse(JSON.parse(readFileSync(marker,'utf8')));
        const current=find(op.id),before=op.before;
        if(before&&before.id!==op.id||!before&&(op.kind!=='install'||op.hadTarget)||
          op.kind!=='install'&&(!op.hadTarget||op.version!==before?.version))throw Error('WORLD_RESTORE_FAILED');
        const unchanged=before?current?.revision===before.revision&&current.createdAt===before.createdAt&&
          current.version===before.version:!current;
        if(unchanged&&(op.kind!=='migrate'||directory(join(work,'next')))){
          if(op.kind==='install'&&!directory(join(work,'next')))checkManifest(target(op),op.id,op.version);
          rollback(work,op);
          unlinkSync(marker);
        }else{
          if(op.kind==='delete'){
            if(current||directory(target(op)))throw Error('WORLD_RESTORE_FAILED');
          }else{
            const expected=op.kind==='migrate'?before!.revision:(before?.revision??0)+1;
            if(current?.version!==op.version||current.revision!==expected||before&&current.createdAt!==before.createdAt||
              directory(join(work,'next')))throw Error('WORLD_RESTORE_FAILED');
            checkManifest(versionRoot(op.id,op.version),op.id,op.version);
          }
          finish(work,op);
        }
      }
      // Only reclaim known staging entries. Preserve unfamiliar or incomplete directories.
      const entries=await readdir(work);
      if(!stat&&entries.some(entry=>!['draft','input','next','old','snapshot','world.zip'].includes(entry)))continue;
      await rm(work,{recursive:true,force:true});
    }
  }
  return {installation,versionRoot,temporary,recover};
}

function checkManifest(root:string,id:string,version:string){
  const file=join(root,'world.json');
  if(!lstatSync(file,{throwIfNoEntry:false})?.isFile())throw Error('WORLD_DIRECTORY_CONFLICT');
  const card=JSON.parse(readFileSync(file,'utf8'));
  if(card?.data?.id!==id||card.data.publication?.release?.version!==version)throw Error('WORLD_DIRECTORY_CONFLICT');
}
