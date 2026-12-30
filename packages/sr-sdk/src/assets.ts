import {useMemo} from 'react';
import type {Asset} from '@sillyrealms/contracts/assets';
import type {ProviderRef} from '@sillyrealms/contracts/plugin';
import type {AssetAPI} from './types.js';
import {useInvoke} from './invoke.js';

export function useSRAssetAPI(){
  const invoke=useInvoke();
  return useMemo<AssetAPI>(()=>({
    get<T>(query?:object){
      return invoke<T>('assets.get',query??{});
    },
    read(input:Asset|string,source?:ProviderRef){
      if(typeof input!=='string'&&!input.url)throw Error('INVALID_ASSET');
      const ref=typeof input==='string'?{...source,uri:input}:
        {providerType:input.providerType,providerId:input.providerId,uri:input.uri,url:input.url};
      return invoke<Blob>('assets.read',ref);
    },
    async write(path,file){
      return invoke<Asset>('assets.write',{path,bytes:await file.arrayBuffer()});
    },
  }),[invoke]);
}
