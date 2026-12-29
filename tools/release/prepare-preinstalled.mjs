import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fetchSnapshot,verifyActionSuggestions} from '@sillyrealms/server/preinstall';

const repository=process.argv[2];
if(!repository)throw Error('Expected owner/repository');
const path=join(import.meta.dirname,'../../distribution/manifest.json');
const manifest=JSON.parse(await readFile(path,'utf8'));
const {item,bytes}=await fetchSnapshot(repository);
const entries=manifest.preinstall.plugins;
const previous=entries.find(p=>p.id===item.id);
if(previous&&previous.repositoryId!==item.repositoryId)throw Error('PLUGIN_ORIGIN_CONFLICT');
if(item.id==='sillyrealms/action-suggestions')await verifyActionSuggestions(item,bytes);
if(entries.some(p=>p.id!==item.id&&p.source===item.file))
  throw Error('PLUGIN_ID_CONFLICT');
const {file,...lock}=item;
const entry={source:file,...lock};
if(previous)entries.splice(entries.indexOf(previous),1,entry);
else entries.push(entry);
const directory=join(import.meta.dirname,'../../distribution/preinstall/plugins');
await mkdir(directory,{recursive:true});
await writeFile(join(directory,item.file),bytes);
await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
console.log(item);
