import {execFileSync} from 'node:child_process';
import {defineConfig,type Rollup} from 'vite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

function dependency(id:string){
  const path=id.replaceAll('\\','/');
  const marker='/node_modules/';
  const start=path.lastIndexOf(marker);
  return start===-1?'':path.slice(start+marker.length);
}

function knownWarning({code,id,message}:Rollup.RollupLog){
  const file=dependency(id??'');
  // Both builds run entirely on the client. Match only the two router entry points.
  if(code==='MODULE_LEVEL_DIRECTIVE'&&message.includes('"use client"'))
    return file==='react-router/dist/development/index.mjs'||file==='react-router/dist/development/dom-export.mjs';
  // Zod mentions the marker in prose. Keep diagnostics for actual annotations.
  if(code!=='INVALID_ANNOTATION'||!message.includes('@__PURE__'))return false;
  return (file==='zod/v4/core/util.js'&&message.includes('IIFE: esbuild never tree-shakes'))||
    (file==='zod/v4/core/regexes.js'&&message.includes('Anchors a pattern source'));
}

function chunk(id:string,frame:boolean){
  const name=dependency(id).split('/',1)[0]!;
  if(['react','react-dom','scheduler'].includes(name))return 'react';
  if(!frame)return ['react-router','react-router-dom'].includes(name)?'react':undefined;
  if(name==='zod')return 'schema';
  if(['@codemirror','@lezer','@marijn','style-mod','w3c-keyname'].includes(name))return 'editor';
}

export default defineConfig(({mode})=>{
  const frame=mode==='frame';
  const identity=JSON.parse(execFileSync(process.execPath,[
    resolve(import.meta.dirname,'../../tools/release/build-branding.mjs'),
  ],{encoding:'utf8'}));
  return {
    define:{__SR_WORDMARKS__:JSON.stringify({cut:identity.cut,soft:identity.soft})},
    plugins:frame?[{name:'compiler-wasm',buildStart(){
      this.emitFile({type:'asset',fileName:'esbuild.wasm',source:readFileSync(resolve(import.meta.dirname,
        '../../packages/sr-ui-compiler/node_modules/esbuild-wasm/esbuild.wasm'))});
    }}]:[{
      name:'sr-brand',
      buildStart(){this.emitFile({type:'asset',fileName:'assets/favicon.svg',source:identity.favicon});},
      configureServer(server){
        server.middlewares.use('/assets/favicon.svg',(_req,res)=>{
          res.setHeader('Content-Type','image/svg+xml');
          res.end(identity.favicon);
        });
      },
    }],
    build:{target:'es2022',outDir:frame?'dist/frame':'dist/host',rollupOptions:{
      input:frame?'frame.html':'index.html',
      onwarn(warning,report){if(!knownWarning(warning))report(warning);},
      output:{onlyExplicitManualChunks:true,manualChunks:id=>chunk(id,frame)},
    }},
  };
});
