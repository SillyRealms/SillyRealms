import {useEffect} from 'react';
import {reportFirstFrame} from '../transport/http.js';
import {currentLocale} from '../../ui/i18n/instance.js';
import {createRoutesFromElements,Navigate,Route,useRouteError} from 'react-router-dom';
import {ErrorNotice,Loading} from '../../ui/app/ui.js';
import {NotificationProvider} from '../../ui/components/ui/Notifications.js';
import {ManagementProvider} from '../controls/management/ManagementData.js';
import {WorldLibraryPage,loadWorldDetailPage} from '../pages/worlds/index.js';
import {loadPluginHomePage,PluginPagesProvider} from '../plugin-pages/index.js';
import {AppShell} from './AppShell.js';

let sent=false;
export function FirstFrame(){
  useEffect(()=>{
    if(sent)return;
    let frame=requestAnimationFrame(()=>{
      frame=requestAnimationFrame(()=>{
        if(!sent)reportFirstFrame(currentLocale());
        sent=true;
      });
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  return null;
}

function App(){
  return <NotificationProvider><ManagementProvider ready={<FirstFrame/>}><PluginPagesProvider><AppShell/></PluginPagesProvider></ManagementProvider></NotificationProvider>;
}

function RouteError(){
  return <><FirstFrame/><ErrorNotice message={useRouteError()} onRetry={()=>location.reload()}/></>;
}

const plugins=async()=>({Component:(await import('../pages/plugins/index.js')).PluginsPage});

// Resolve the initial route in parallel with appearance loading, including session deep links.
export const routes=createRoutesFromElements(
  <Route element={<App/>} errorElement={<RouteError/>} hydrateFallbackElement={<Loading fill/>}>
    <Route path="/" element={<Navigate to="/worlds" replace/>}/>
    <Route path="/worlds" element={<WorldLibraryPage/>}/>
    <Route path="/worlds/:worldId" lazy={loadWorldDetailPage}/>
    <Route path="/sessions" element={<Navigate to="/worlds" replace/>}/>
    <Route path="/sessions/:sessionId" lazy={async()=>({Component:(await import('../pages/session/index.js')).SessionPage})}/>
    <Route path="/agent-definitions" lazy={async()=>({Component:(await import('../pages/agent-definitions/index.js')).AgentLibraryPage})}/>
    <Route path="/models/:modelId?" lazy={async()=>({Component:(await import('../pages/models/index.js')).ModelsPage})}/>
    <Route path="/providers" element={<Navigate to="/models" replace/>}/>
    <Route path="/plugins" lazy={plugins}/>
    <Route path="/plugins/:publisher/:name" lazy={plugins}/>
    <Route path="/plugins/:publisher/:name/home" lazy={loadPluginHomePage}/>
    <Route path="/plugins/:publisher/:name/settings" lazy={plugins}/>
    <Route path="/settings" lazy={async()=>({Component:(await import('../pages/settings/index.js')).SettingsPage})}/>
    <Route path="*" element={<Navigate to="/worlds" replace/>}/>
  </Route>
);
