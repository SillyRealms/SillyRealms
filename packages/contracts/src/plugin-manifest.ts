import {z} from 'zod';
import {hookNames} from './hooks.js';
import {pluginIdPattern,pluginSpec} from './plugin.js';
import {contributions,references,uniqueIds} from './stage.js';

export {pluginSpec};
export const pluginId=z.string().regex(pluginIdPattern);
// Keep SemVer numeric identifiers as strings so comparisons never lose precision.
const semver=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?!0\d+(?:[.+]|$))[a-zA-Z0-9-]+(?:\.(?!0\d+(?:[.+]|$))[a-zA-Z0-9-]+)*))?(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/;
export const version=z.string().regex(semver);
export function versionParts(value:string){
  const match=semver.exec(value);
  if(match)return {core:match.slice(1,4),pre:match[4]?.split('.')};
}

const text=z.string().trim().min(1);
const key=z.string().regex(/^(?!constructor$|prototype$)[A-Za-z][A-Za-z0-9_]*$/);
const unique=(rows:unknown[])=>new Set(rows).size===rows.length;
const tool=z.strictObject({
  name:key,title:text,description:text,
  arguments:z.record(key,z.enum(['string','number','boolean'])).optional(),
});
export const pluginIdentity=z.strictObject({id:pluginId,version});
const runtimeFields=['variables','dynamicContext','tools','hooks'] as const;
const uiFields=['slots','messageRules'] as const;

// The host also enforces platform-specific limits and portable package filenames.
export function createPluginManifestSchema(validatePath?:(value:string)=>string){
  const path=z.string().min(1).regex(/^(?!\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))(?!.*\/\/)(?!.*\/$)[^\\\u0000-\u001f\u007f%?#:*"<>|]+$/u)
    .refine(value=>{
      if(!validatePath)return true;
      try{return validatePath(value)===value;}catch{return false;}
    });
  const component=path.regex(/^components\/.*\.tsx$/);
  const pages=z.strictObject({home:component.optional(),settings:component.optional()})
    .refine(value=>!!(value.home||value.settings),'EMPTY_PLUGIN_PAGES').meta({minProperties:1});
  const runtime=z.strictObject({
    entry:z.literal('quickjs'),path:path.regex(/^runtime\/.*\.js$/),
    hooks:z.array(z.enum(hookNames)).nonempty().refine(unique).meta({uniqueItems:true}).optional(),
    variables:z.array(key).nonempty().refine(unique).meta({uniqueItems:true}).optional(),
    dynamicContext:z.literal(true).optional(),
    tools:z.array(tool).nonempty().refine(rows=>unique(rows.map(t=>t.name))).optional(),
  }).refine(r=>runtimeFields.some(key=>r[key]),'EMPTY_PLUGIN_RUNTIME')
    .meta({anyOf:runtimeFields.map(key=>({required:[key],properties:{[key]:{}}}))});
  const agent=z.strictObject({
    id:z.string().regex(/^(?!\s)(?![^#]*\s$)[^#]+$/),path:path.regex(/^agents\/.*\.json$/),install:z.boolean().optional(),
  });
  const ui=z.strictObject({
    components:z.array(z.strictObject({id:z.string().regex(/^[A-Za-z]\w*$/),path:component})).superRefine(uniqueIds).optional(),
    slots:contributions.slots.optional(),messageRules:contributions.messageRules.optional(),
  }).superRefine((value,ctx)=>{
    if(!uiFields.some(key=>value[key]?.length))ctx.addIssue({code:'custom',message:'EMPTY_PLUGIN_UI'});
    references(value.components??[],value.slots??[],value.messageRules??[],ctx);
  }).meta({anyOf:uiFields.map(key=>({required:[key],properties:{[key]:{type:'array',minItems:1}}}))});
  return pluginIdentity.extend({
    specVersion:z.literal(pluginSpec),name:text,description:z.string().optional(),author:text.optional(),
    license:text.optional(),icon:path.optional(),minHostVersion:version.optional(),homepage:z.url().optional(),
    locales:z.partialRecord(z.enum(['zh-CN','en','ja']),path).optional(),
    ui:ui.optional(),pages:pages.optional(),pinned:z.boolean().optional(),runtime:runtime.optional(),
    agents:z.array(agent).nonempty().refine(rows=>unique(rows.map(a=>a.id))).optional(),
  }).refine(value=>!value.pinned||!!value.pages?.home,{path:['pinned'],message:'PLUGIN_HOME_REQUIRED'})
    .meta({if:{required:['pinned'],properties:{pinned:{const:true}}},
      then:{required:['pages'],properties:{pages:{required:['home']}}}});
}

export const pluginManifestSchema=createPluginManifestSchema();
export type PluginManifest=z.output<typeof pluginManifestSchema>;
export type PluginPages=NonNullable<PluginManifest['pages']>;
export type ToolDeclaration=z.output<typeof tool>;
export function pluginManifestJsonSchema(){
  return z.toJSONSchema(pluginManifestSchema,{io:'input',target:'draft-2020-12'});
}
