import {readThemeZip} from './archive.js';
import {readThemeDirectory,type BasicColors} from './theme-directory.js';
import {compileReadingStyle} from './reading-style.js';

export async function checkThemePackage(bytes:Uint8Array,defaults:BasicColors={}){
  const pack=await readThemeZip(bytes);
  const manifest=JSON.parse(pack.manifest);
  const {id,definition}=readThemeDirectory({manifest,css:pack.css},defaults);
  if(pack.folder&&pack.folder!==id)throw Error('主题目录应与 ID 一致');
  if(pack.reading)compileReadingStyle(new TextDecoder('utf8',{fatal:true}).decode(pack.reading));
  return {id,mode:definition.baseMode,version:String(manifest.version),pack};
}
