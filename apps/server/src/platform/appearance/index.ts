export {syncThemes} from './builtin.js';
import type {BuiltinTheme} from './builtin.js';
export {checkThemePackage} from './package.js';
import {createThemeFiles} from './themes.js';
import {createImportTheme} from './import.js';
import {MarkdownStyles} from './markdown.js';
import {readThemeDirectory} from './theme-directory.js';
import {parseThemeStyle} from './theme-style.js';
import {resolveTheme} from './theme-palette.js';
import {readLegacyOption} from './theme-file.js';
import {compileReadingStyle} from './reading-style.js';
export function appearance(root:string,packages:readonly BuiltinTheme[]){
  const builtin=new Set(packages.map(t=>t.id));
  const protectedIds=new Set(packages.filter(t=>t.files['reading.css']).map(t=>'theme-'+t.id));
  const defaults=Object.fromEntries(packages.filter(t=>t.defaultFor).map(t=>[t.defaultFor,t.id]));
  const themes=createThemeFiles(root,builtin);
  const markdownStyles=new MarkdownStyles(root,protectedIds);
  const importTheme=createImportTheme({themes,markdownStyles});

  function list(){
    const items=themes.list().items.map(({theme})=>{
      const {definition,names}='manifest' in theme?readThemeDirectory(theme):readLegacyOption(theme);
      const css='manifest' in theme?theme.css:null;
      return {...resolveTheme(definition),names,builtin:builtin.has(definition.id),
        host:css?parseThemeStyle(css).sheet:'',frame:css?parseThemeStyle(css,true).sheet:''};
    });
    const order=packages.map(t=>t.id);
    const rank=(id:string)=>builtin.has(id)?order.indexOf(id):order.length;
    return {items:items.sort((a,b)=>rank(a.id)-rank(b.id)),defaults};
  }
  return {list,importTheme,remove:themes.remove,markdown:{
    list:()=>{const result=markdownStyles.list();return {...result,items:result.items.map(t=>protectedIds.has(t.id)?{...t,builtin:true}:t)};},remove:(id:string)=>markdownStyles.remove(id),
    import:(file:string,bytes:Uint8Array)=>markdownStyles.import(file,bytes),
    read(id:string){const result=markdownStyles.read(id);return {...result,css:compileReadingStyle(result.source)};},
  }};
}
export {languageNames} from './locale.js';
export type {ThemeDirectory} from './theme-directory.js';
