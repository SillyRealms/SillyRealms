import type {UIContribution} from '@sillyrealms/contracts/stage';
import type {WorldRead} from '../world/read/index.js';
import {parseSRAssetUri} from '../infra/files/package-path.js';

export function presentation({ui,revision,...data}:ReturnType<WorldRead['presentation']>):UIContribution{
  const components=(ui?.components??[]).map(({id,path})=>({id,path:parseSRAssetUri(path,'components')}));
  const slots=ui?.slots??[];
  return {kind:'world',name:data.name,version:String(revision),components,slots,
    messageRules:ui?.messageRules??[],viewData:data as Extract<UIContribution,{kind:"world"}>["viewData"]};
}
