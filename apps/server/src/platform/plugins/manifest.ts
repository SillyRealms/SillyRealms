import {
  createPluginManifestSchema,pluginId,pluginIdentity as identity,pluginSpec,version,versionParts as parts,type PluginManifest,
} from '@sillyrealms/contracts/plugin-manifest';
import {validatePackagePath} from '../../infra/files/package-path.js';

export {pluginId,identity,version,parts};
export function compareVersion(a:string,b:string){
  const left=parts(a),right=parts(b);
  if(!left||!right)throw Error('INVALID_VERSION');
  function compare(x:string,y:string){
    if(x===y)return 0;
    const n=/^\d+$/.test(x),m=/^\d+$/.test(y);
    if(n!==m)return n?-1:1;
    if(n&&x.length!==y.length)return x.length-y.length;
    return x<y?-1:1;
  }
  for(let i=0;i<3;i++){
    const delta=compare(left.core[i]!,right.core[i]!);
    if(delta)return delta;
  }
  if(!left.pre||!right.pre)return Number(!!right.pre)-Number(!!left.pre);
  for(let i=0;i<Math.min(left.pre.length,right.pre.length);i++){
    const delta=compare(left.pre[i]!,right.pre[i]!);
    if(delta)return delta;
  }
  return left.pre.length-right.pre.length;
}
export function compatible(info:{specVersion:string|number;minHostVersion?:string|undefined}){
  return info.specVersion===pluginSpec&&(!info.minHostVersion||compareVersion('0.1.0',info.minHostVersion)>=0);
}
export function requirePluginSpec({id,specVersion}:{id:string;specVersion:string|number}){
  if(specVersion!==pluginSpec)throw Object.assign(Error('PLUGIN_SPEC_UNSUPPORTED'),{
    packageField:(pluginId.safeParse(id).data??'plugin')+'.manifest.json.specVersion',
  });
}
const manifest=createPluginManifestSchema(validatePackagePath);
export function parseDeclaration(raw:unknown):PluginManifest{
  const result=manifest.safeParse(raw);
  if(!result.success){
    const spec=(raw as {specVersion?:unknown}|null)?.specVersion;
    const id=pluginId.safeParse((raw as {id?:unknown}|null)?.id).data??'plugin';
    if(typeof spec==='string'||typeof spec==='number')requirePluginSpec({id,specVersion:spec});
    const issue=result.error.issues[0]!;
    const field=issue.code==='unrecognized_keys'?[...issue.path,issue.keys[0]]:issue.path;
    throw Object.assign(Error('INVALID_REQUEST'),{
      packageField:[id,'manifest.json',...field].join('.'),
    });
  }
  return result.data;
}
export function parseManifest(raw:unknown):PluginManifest{
  const declaration=parseDeclaration(raw);
  if(!compatible(declaration))throw Error('HOST_VERSION_UNSUPPORTED');
  return declaration;
}
