import type {Asset,AssetPage,AssetSources} from '@sillyrealms/contracts/assets';
import {methods,type Identity,type Method} from '@sillyrealms/contracts/frame';
import {segment,type Client,type RequestOptions} from '../transport/http.js';

export type AssetCaller=Identity & {assetSources?:()=>AssetSources};
type AssetMethod=Extract<Method,`assets.${string}`>;
export async function dispatchAssets(client:Client,sid:string|null,caller:AssetCaller,method:AssetMethod,value:unknown,opts:RequestOptions){
  const {providerType,providerId,scope}=caller;
  if(providerType==='platform'||scope==='platform')throw Error('INVALID_CALLER');
  if(sid&&!opts.token)throw Error('BINDING_REQUIRED');
  const local=(uri:string)=>{
    const relative=uri.replace(/^sr-asset:\/\//,'');
    if(!relative.startsWith('assets/')||relative.toLowerCase()==='assets/sr-stage-npm.cjs')throw Error('INVALID_ASSET_PATH');
    const path='/assets/'+providerType+'s/'+[...providerId.split('/'),...relative.split('/')].map(segment).join('/');
    return {relative,path};
  };
  const absolute=(asset:Asset):Asset=>({...asset,url:client.api+asset.url});
  if(!sid){
    if(method!=='assets.get')throw Error('SESSION_REQUIRED');
    const input=methods[method].parse(value);
    if(!('uri' in input)||'providerType' in input)throw Error('SESSION_REQUIRED');
    const {relative,path}=local(input.uri);
    return client.request(path,'HEAD',undefined,opts).then(response=>{
      if(response.status===404)return null;
      if(!response.ok)throw Error('ASSET_ACCESS_DENIED');
      return {providerType,providerId,uri:'sr-asset://'+relative,url:client.api+path,
        size:Number(response.headers.get('Content-Length')),mimeType:response.headers.get('Content-Type')};
    });
  }
  const base='/sessions/'+segment(sid)+'/assets/';
  const visible=()=>client.call<AssetSources>(base+'get','POST',{},opts);
  async function target(request:object){
    const ref='providerType' in request&&'providerId' in request?request:{providerType,providerId};
    const match=(d:AssetSources[number])=>d.providerType===ref.providerType&&d.providerId===ref.providerId;
    const current=caller.assetSources?.().find(match)??(await visible()).find(match);
    if(!current)throw Error('ASSET_ACCESS_DENIED');
    return {...request,providerType:current.providerType,providerId:current.providerId,expectedVersion:current.version};
  }
  switch(method){
    case 'assets.get':{
      const request=methods[method].parse(value);
      if(!Object.keys(request).length)return visible();
      const result=await client.call<Asset|AssetPage|null>(base+'get','POST',await target(request),opts);
      if(!result)return null;
      return 'items' in result?{...result,items:result.items.map(absolute)}:absolute(result);
    }
    case 'assets.read':{
      const input=methods[method].parse(value);
      if(input.url){
        if(!input.url.startsWith(client.api+'/assets/resolved/'))throw Error('ASSET_ACCESS_DENIED');
        input.url=input.url.slice(client.api.length);
      }
      const response=await client.request(base+'read','POST',await target(input),opts);
      if(!response.ok)throw Error((await response.json()).errorCode);
      return response.blob();
    }
    case 'assets.write':{
      const {path,bytes}=methods[method].parse(value);
      return client.call<Asset>(local(path).path,'POST',bytes,opts).then(absolute);
    }
  }
}
