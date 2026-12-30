import {useTranslation} from 'react-i18next';
import type {PluginPage} from '@sillyrealms/contracts/plugin';
import {useNavigate} from 'react-router-dom';
import {Button} from '../../ui/components/ui/Button.js';
import {useNotify} from '../../ui/components/ui/Notifications.js';
import {pluginPath} from '../client/plugins.js';

type Props={id:string;page:PluginPage;error:string;retry:()=>void};
export function PluginPageError({id,page,error,retry}:Props){
  const {t}=useTranslation('common');
  const navigate=useNavigate(),notify=useNotify();
  const detail=[id,page,error.slice(0,4096)].join('\n');
  async function copy(){
    try{await navigator.clipboard.writeText(detail);notify({key:'common:pluginPageCopied',feedback:'copied'});}
    catch(error){notify({error});}
  }
  return <section className="stage-error">
    <h2 role="alert">{t('pluginPageFailed')}</h2>
    <Button variant="primary" onClick={retry}>{t('pluginPageRetry')}</Button>{' '}
    <Button onClick={()=>navigate(pluginPath(id),{replace:true})}>{t('pluginPageBack')}</Button>
    <details><summary>{t('pluginPageDetails')}</summary>
      <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{detail}</pre>
      <Button onClick={()=>void copy()}>{t('pluginPageCopy')}</Button>
    </details>
  </section>;
}
