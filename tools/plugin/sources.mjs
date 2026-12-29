import {constants,createReadStream} from 'node:fs';
import {lstat,mkdir,opendir,writeFile,rename,unlink} from 'node:fs/promises';
import {buffer} from 'node:stream/consumers';
import {randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {createMeter} from '@sillyrealms/server/plugin-authoring';

export {createMeter};

export async function stat(path){
  try{return await lstat(path);}
  catch(error){if(error.code!=='ENOENT')throw error;}
}

// All input and generated paths stay under the selected project. Do not follow symlinks.
export async function inputFile(root,path,measure){
  let current=root,info;
  for(const part of path.split('/')){
    if(!part||part==='.'||part==='..'||part.includes('\\'))throw Error('Invalid package path: '+path);
    current=join(current,part);
    info=await stat(current);
    if(!info||info.isSymbolicLink()||(!info.isDirectory()&&!info.isFile()))throw Error('Missing or unsafe package file: '+path);
  }
  if(!info?.isFile())throw Error('Missing or unsafe package file: '+path);
  const size=info.size;
  measure(path,size);
  // end is inclusive. Read at most one extra byte so a growing file fails the size check.
  return {size,open:()=>createReadStream(current,{flags:constants.O_RDONLY|constants.O_NOFOLLOW,end:size})};
}

export async function readInput(root,path,measure=createMeter()){
  const file=await inputFile(root,path,measure);
  const bytes=await buffer(file.open());
  if(bytes.length!==file.size)throw Error('PLUGIN_SOURCE_CHANGED');
  return bytes;
}

export async function* files(root,path){
  const info=await stat(join(root,path));
  if(!info)return;
  if(info.isFile()){yield path;return;}
  if(!info.isDirectory())throw Error('Unsupported file or symbolic link: '+path);
  for await(const {name} of await opendir(join(root,path))){
    if(name.startsWith('.')||name==='node_modules')continue;
    yield* files(root,path+'/'+name);
  }
}

export async function output(root,path,content){
  let parent=root;
  for(const part of dirname(path).split('/')){
    parent=join(parent,part);
    const info=await stat(parent);
    if(!info)await mkdir(parent);
    else if(!info.isDirectory())throw Error('Unsafe output directory: '+parent);
  }
  const target=join(root,path);
  const temp=target+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(temp,content,{flag:'wx'});
    await rename(temp,target);
  }finally{await unlink(temp).catch(error=>{if(error.code!=='ENOENT')throw error;});}
  return target;
}
