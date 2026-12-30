export {PluginPagesProvider,usePluginPages,PluginNavigation} from './navigation.js';
import {lazy} from 'react';
export const PluginPageView=lazy(async()=>({default:(await import('./PluginPageView.js')).PluginPageView}));
export const loadPluginHomePage=async()=>({Component:(await import('./PluginHome.js')).PluginHome});
export {PluginPageError} from './PluginPageError.js';
export {usePluginResource} from './resource.js';
