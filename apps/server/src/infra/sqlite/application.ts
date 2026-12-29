import {closeSync,existsSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,readSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openDatabase} from './connection.js';
import {checkIntegrity,checkLayout,migrate,validatePlan,type MigrationPlan} from './migrate.js';
export type {MigrationPlan} from './migrate.js';

const id=0x53525633;
function identify(path:string,plan:MigrationPlan){
  if(!lstatSync(path).isFile())throw Error('INVALID_DATABASE');
  const fd=openSync(path,'r');
  try {
    const header=Buffer.alloc(100);
    const size=readSync(fd,header);
    const version=header.readUInt32BE(60);
    if(size!==100||header.readUInt32BE(68)!==id||version<plan.baseline||version>plan.current)
      throw Error('DATABASE_IDENTITY');
  }finally{closeSync(fd);}
}
function claim(root:string){
  const path=join(root,'.sr-v3.pid');
  if(existsSync(path)){
    if(!lstatSync(path).isFile())throw Error('DATA_ROOT_BUSY');
    const pid=Number(readFileSync(path,'utf8'));
    if(!Number.isSafeInteger(pid)||pid<=0)throw Error('DATA_ROOT_BUSY');
    try {process.kill(pid,0);throw Error('DATA_ROOT_BUSY');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw Error('DATA_ROOT_BUSY');}
    unlinkSync(path);
  }
  writeFileSync(path,String(process.pid),{flag:'wx',mode:0o600});
  return ()=>unlinkSync(path);
}
type Prepare = (create:(directory:string)=>void,verify:(path:string)=>void)=>void;
export async function application(root:string,schemas:readonly string[],plan:MigrationPlan,prepare?:Prepare){
  if(!isAbsolute(root))throw Error('INVALID_DATA_ROOT');
  validatePlan(plan);
  mkdirSync(root,{recursive:true,mode:0o700});
  const file='application.sqlite',path=join(root,file);
  const release=claim(root);
  function initialize(db:ReturnType<typeof openDatabase>){
    db.transaction(()=>{
      for(const schema of schemas)db.exec(schema);
      db.exec('PRAGMA application_id='+id+'; PRAGMA user_version='+plan.current);
      checkIntegrity(db);
    });
  }
  try {
    prepare?.(directory=>{
      const staged=openDatabase({root:directory,file});
      try{
        const identity=staged.prepare('PRAGMA application_id').get()?.application_id;
        const version=staged.prepare('PRAGMA user_version').get()?.user_version;
        if(identity===0&&version===0&&!staged.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get())initialize(staged);
        else{
          identify(join(directory,file),plan);
          checkIntegrity(staged);
        }
      }finally{staged.close();}
    },target=>identify(target,plan));
    const names=readdirSync(root);
    const fresh=!names.includes(file);
    if(fresh&&(prepare||names.some(name=>name!=='.sr-v3.pid')))throw Error('FOREIGN_DATA_ROOT');
    if(!fresh)identify(path,plan);
    const db=openDatabase({root,file});
    try {
      if(fresh)initialize(db);
      else {
        const version=db.prepare('PRAGMA user_version').get()?.user_version;
        if(db.prepare('PRAGMA application_id').get()?.application_id!==id||
          typeof version!=='number'||version<plan.baseline||version>plan.current)throw Error('DATABASE_IDENTITY');
        if(version<plan.current)await migrate(db,root,schemas,plan,version);
        else {
          checkIntegrity(db);
          const actual=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row=>row.name));
          for(const [,name] of schemas.join('\n').matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/gi))
            if(!name||!actual.has(name))throw Error('DATABASE_INCOMPLETE');
          checkLayout(db,schemas);
        }
      }
      let closed=false;
      return {backup:async(path:string)=>{
        const pages=await db.backup(path);
        const copy=new DatabaseSync(path,{readOnly:true});
        try{checkIntegrity(copy);}finally{copy.close();}
        return pages;
      },exec:db.exec,prepare:db.prepare,transaction:db.transaction,
        close(){if(closed)return;closed=true;try{db.close();}finally{release();}}};
    }catch(error){db.close();throw error;}
  }catch(error){release();throw error;}
}
