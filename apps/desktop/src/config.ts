import { posix, win32 } from 'node:path';

export {authHeader,managementPage,stagePage,webOrigin} from '@sillyrealms/contracts/native';

export function sidebarMaterial(platform: NodeJS.Platform, systemRelease: string) {
  if (platform === 'darwin') return 'sidebar';
  if (platform === 'win32' && Number(systemRelease.split('.')[2]) >= 22621) return 'acrylic';
  return undefined;
}

// Keep the installed profile independent of the product's display name.
export const desktopStorageName = 'SillyRealms Next';

export function desktopDataRoot(platform: NodeJS.Platform, home: string, localAppData?: string) {
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', desktopStorageName, 'data');
  if (platform === 'win32' && localAppData && win32.isAbsolute(localAppData)) return win32.join(localAppData, desktopStorageName, 'data');
  throw Error('无法定位当前用户的桌面应用数据目录');
}

const allowed = /^#\/(?:settings|(?:worlds|models)(?:\/[\w.-]+)?|sessions\/[\w.-]+|plugins(?:\/[a-z0-9][a-z0-9_-]*\/[a-z0-9][a-z0-9_-]*(?:\/(?:home|settings))?)?|presets(?:\?id=[\w.-]+)?)$/;
export function restoreRoute(raw:string){
  const hash = raw.startsWith('#/presets?') ? raw : raw.split('?')[0]!;
  return hash.length<=512 && allowed.test(hash) ? hash : '';
}
