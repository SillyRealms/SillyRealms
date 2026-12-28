import type {Stats} from 'node:fs';
import {lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {validatePackagePath} from './package-path.js';

const key=(name:string)=>name.normalize('NFC').toLowerCase();
export function assetPath(uri:string){
  const path=uri.replace(/^sr-asset:\/\//,'');
  try{return validatePackagePath(path,'assets');}
  catch{throw Error('INVALID_ASSET_PATH');}
}

// Package names are portable across case-sensitive and normalizing filesystems.
async function names(dir:string){
  if(!(await lstat(dir)).isDirectory())throw Error('INVALID_ASSET_PATH');
  const entries=await readdir(dir);
  if(new Set(entries.map(key)).size!==entries.length)throw Error('AMBIGUOUS_ASSET_PATH');
  return entries;
}
export function assetDirectory(root:string){
  async function locate(relative:string){
    let path=root;
    for(const part of assetPath(relative).split('/')){
      const name=(await names(path)).find(n=>n.normalize('NFC')===part.normalize('NFC'));
      if(!name)throw Error('ASSET_NOT_FOUND');
      path=join(path,name);
    }
    if(!(await lstat(path)).isFile())throw Error('INVALID_ASSET_PATH');
    return {path};
  }
  async function list(signal:AbortSignal){
    const files:{path:string;stat:Stats}[]=[];
    async function visit(relative:string){
      signal.throwIfAborted();
      const path=join(root,relative);
      const stat=await lstat(path);
      if(stat.isFile()&&relative!=='assets')files.push({path:relative.normalize('NFC'),stat});
      else if(stat.isDirectory()){
        for(const name of await names(path))await visit(assetPath(relative+'/'+name));
      }else throw Error('INVALID_ASSET_PATH');
    }
    if((await names(root)).includes('assets'))await visit('assets');
    return files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  }
  return {locate,list};
}
