import type {Asset,AssetPage,AssetSources} from '@sillyrealms/contracts/assets';
import {methods,type Method,type Identity} from '@sillyrealms/contracts/frame';
import {segment,type Client,type RequestOptions} from '../transport/http.js';

type AssetMethod=Extract<Method,`assets.${string}`>;
export function dispatchAssets(client:Client,sid:string|null,caller:Identity,method:AssetMethod,value:unknown,opts:RequestOptions){
  const {ownerKind,ownerId,scope}=caller;
  if(ownerKind==='platform'||scope==='platform')throw Error('INVALID_CALLER');
  if(sid&&!opts.token)throw Error('BINDING_REQUIRED');
  const local=(uri:string)=>{
    const relative=uri.replace(/^sr-asset:\/\//,'');
    if(!relative.startsWith('assets/')||relative.toLowerCase()==='assets/sr-stage-npm.cjs')throw Error('INVALID_ASSET_PATH');
    const path='/assets/'+ownerKind+'s/'+[...ownerId.split('/'),...relative.split('/')].map(segment).join('/');
    return {relative,path};
  };
  const absolute=({source,uri,url,size,mimeType}:Asset):Asset=>({source,uri,url:client.api+url,size,mimeType});
  if(!sid){
    if(method!=='assets.get')throw Error('SESSION_REQUIRED');
    const input=methods[method].parse(value);
    if(!('uri' in input)||input.source||input.expectedWorld)throw Error('SESSION_REQUIRED');
    const {relative,path}=local(input.uri);
    return client.request(path,'HEAD',undefined,opts).then(response=>{
      if(response.status===404)return null;
      if(!response.ok)throw Error('ASSET_ACCESS_DENIED');
      return {source:ownerKind==='world'?'world':ownerId,uri:'sr-asset://'+relative,url:client.api+path,
        size:Number(response.headers.get('Content-Length')),mimeType:response.headers.get('Content-Type')};
    });
  }
  const base='/sessions/'+segment(sid)+'/assets/';
  switch(method){
    case 'assets.get':return client.call<Asset|AssetPage|AssetSources|null>(base+'get','POST',methods[method].parse(value),opts).then(result=>{
      if(!result||'plugins' in result)return result;
      if('items' in result)return {...result,items:result.items.map(absolute)};
      return absolute(result);
    });
    case 'assets.read':{
      const input=methods[method].parse(value);
      if(input.url){
        if(!input.url.startsWith(client.api+'/assets/resolved/'))throw Error('ASSET_ACCESS_DENIED');
        input.url=input.url.slice(client.api.length);
      }
      return client.request(base+'read','POST',input,opts).then(async response=>{
        if(!response.ok)throw Error((await response.json()).errorCode);
        return response.blob();
      });
    }
    case 'assets.write':{
      const {path,bytes}=methods[method].parse(value);
      return client.call<Asset>(local(path).path,'POST',bytes,opts).then(absolute);
    }
  }
}
