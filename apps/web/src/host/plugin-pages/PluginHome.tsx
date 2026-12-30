import {Navigate,useParams,useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {pluginIdPattern,type PluginTranslations} from '@sillyrealms/contracts/plugin';
import {PageHeader} from '../../ui/components/ui/PageHeader.js';
import {Button} from '../../ui/components/ui/Button.js';
import {currentLocale} from '../../ui/i18n/instance.js';
import {PluginPageError} from './PluginPageError.js';
import {Loading} from '../../ui/app/ui.js';
import {pluginName,pluginPath} from '../client/plugins.js';
import {PluginPageView} from './PluginPageView.js';
import {usePluginResource} from './resource.js';

type Summary={id:string;name:string;translations:PluginTranslations;home:boolean;instanceId:string|null};
export function PluginHome(){
  const {publisher,name}=useParams();
  const id=publisher+'/'+name;
  return pluginIdPattern.test(id)?<Home key={id} id={id}/>:<Navigate to="/plugins" replace/>;
}
function Home({id}:{id:string}){
  const {t}=useTranslation('common');
  const navigate=useNavigate();
  const path=pluginPath(id);
  const resource=usePluginResource<{item:Summary|null}>(path+'/pages',id);
  if(resource.loading)return <Loading fill/>;
  if(resource.error)return <PluginPageError id={id} page="home" error={resource.errorCode||resource.error} retry={resource.reload}/>;
  const plugin=resource.value?.item;
  if(!plugin)return <Navigate to="/plugins" replace/>;
  if(!plugin.instanceId||!plugin.home)return <Navigate to={path} replace/>;
  return <section style={{height:'100%',display:'flex',flexDirection:'column'}}>
    <div style={{padding:'var(--page-header-top) var(--page-inset) 0'}}>
      <PageHeader title={pluginName(plugin,currentLocale())}
        actions={<Button onClick={()=>navigate(path)}>{t('pluginManagement')}</Button>}/>
    </div>
    <div style={{flex:1,minHeight:0,overflow:'auto'}}>
      <PluginPageView id={id} instanceId={plugin.instanceId} page="home" onStale={resource.refresh}/>
    </div>
  </section>;
}
