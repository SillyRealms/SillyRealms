import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {checkThemePackage} from './package.js';

export type BuiltinTheme={
  id:string;version:string;defaultFor?:'dark'|'light'|undefined;
  files:{'manifest.json':string;'theme.css':string;'reading.css'?:string|undefined};
  open:()=>Promise<Uint8Array>;
};
const manifest='manifest.json',css='theme.css',owner='.reading-sha256';
const stat=(file:string)=>lstatSync(file,{throwIfNoEntry:false});
function hash(file:string){
  const info=stat(file);
  if(!info)return;
  if(!info.isFile())throw Error('UNSAFE_THEME_FILE');
  return info.size<=1024*1024?createHash('sha256').update(readFileSync(file)).digest('hex'):'';
}
function directory(path:string){
  mkdirSync(path,{recursive:true});
  if(!stat(path)?.isDirectory())throw Error('UNSAFE_THEME_DIRECTORY');
}
function checkDirectory(path:string){
  const info=stat(path);
  if(!info)return;
  if(!info.isDirectory()||readdirSync(path).some(f=>![manifest,css,owner].includes(f)||!stat(join(path,f))?.isFile()))
    throw Error('THEME_DIRECTORY_CONFLICT');
}

export async function syncThemes(root:string,themes:readonly BuiltinTheme[]){
  const styles=join(root,'styles'),folder=join(styles,'themes'),reading=join(styles,'markdown');
  for(const dir of [styles,folder,reading])directory(dir);
  for(const theme of themes){
    const {id,files}=theme;
    const target=join(folder,id),style=join(reading,'theme-'+id+'.css');
    const stage=join(styles,'.install-'+id),previous=join(stage,'previous'),priorCss=join(stage,'previous.css');
    const next=join(stage,'next'),newCss=join(stage,'next.css'),ready=join(stage,'ready');
    const expected=files['reading.css'];
    const owned=()=>{
      const path=join(target,owner);
      return stat(path)?.isFile()&&stat(path)!.size===64?readFileSync(path,'utf8'):undefined;
    };
    function complete(){
      return hash(join(target,manifest))===files[manifest]&&hash(join(target,css))===files[css]&&
        (expected?hash(style)===expected&&owned()===expected:!stat(join(target,owner)));
    }
    function recover(){
      if(!stat(stage))return;
      if(!stat(stage)?.isDirectory())throw Error('UNSAFE_THEME_STAGE');
      checkDirectory(previous);
      checkDirectory(next);
      if(readdirSync(stage).some(f=>!['previous','next'].includes(f)&&
        (!['ready','previous.css','next.css'].includes(f)||!stat(join(stage,f))?.isFile())))throw Error('UNSAFE_THEME_STAGE');
      if(stat(ready)&&!complete()){
        if(stat(previous)){
          if(stat(target))rmSync(target,{recursive:true});
          renameSync(previous,target);
        }
        if(stat(priorCss)){
          if(stat(style))rmSync(style);
          renameSync(priorCss,style);
        }
      }
      rmSync(stage,{recursive:true});
    }
    checkDirectory(target);
    if(stat(style)&&!stat(style)?.isFile())throw Error('UNSAFE_THEME_FILE');
    recover();
    if(complete())continue;
    const {pack,version,id:actual,mode}=await checkThemePackage(await theme.open());
    if(actual!==id||version!==theme.version||theme.defaultFor&&mode!==theme.defaultFor)throw Error('INVALID_BUILTIN_THEME');
    const previousOwner=owned();
    if(expected&&stat(style)&&!previousOwner&&hash(style)!==expected)throw Error('READING_STYLE_CONFLICT');
    const removeOld=!expected&&previousOwner!==undefined&&previousOwner===hash(style);
    mkdirSync(stage,{mode:0o700});
    try{
      mkdirSync(next);
      writeFileSync(join(next,manifest),pack.manifest);
      writeFileSync(join(next,css),pack.css);
      if(expected&&pack.reading){
        writeFileSync(join(next,owner),expected);
        writeFileSync(newCss,pack.reading);
      }
      writeFileSync(ready,'',{flush:true});
      if(stat(target))renameSync(target,previous);
      if((expected||removeOld)&&stat(style))renameSync(style,priorCss);
      renameSync(next,target);
      if(expected)renameSync(newCss,style);
      if(!complete())throw Error('BUILTIN_THEME_INTEGRITY');
    }finally{recover();}
  }
}
