import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {PluginPage} from '@sillyrealms/contracts/plugin';
import {useSurface} from '../controls/appearance/index.js';
import {PackageView} from '../stage/index.js';
import {PluginPageError} from './PluginPageError.js';

type Props={id:string;instanceId:string;page:PluginPage;onStale:()=>void};
export function PluginPageView(props:Props){
  return <Instance key={props.id+'/'+props.page+'/'+props.instanceId} {...props}/>;
}
function Instance(props:Props){
  const {t}=useTranslation('common');
  const surface=useSurface();
  const [error,fail]=useState('');
  if(!error)return <PackageView {...props} {...surface} onError={fail} title={t(props.page==='home'?'pluginHome':'pluginSettings')}/>;
  return <PluginPageError id={props.id} page={props.page} error={error} retry={()=>fail('')}/>;
}
