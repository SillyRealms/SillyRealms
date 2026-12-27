import type {WorldStore} from '../store/index.js';
import {createFiles,worldUI} from '../content/index.js';
export type WorldTarget={worldId:string;sessionId:string;openingId:string;userCharacterId:string};
export function createWorldRead({transaction,saves,worlds}:WorldStore,root:string) {
  const files=createFiles(root);
  return {presentation(id:string){
    const data=worlds.presentation(id);
    return {...data,ui:worldUI.nullable().parse(data.ui)};
  },revision:worlds.revision,ui:worlds.ui,
    async style(id:string,uri:string){
      const target=worlds.installed(id);
      const result=await files.style(target,uri);
      worlds.verify(target);
      return result;
    },
    async components(id:string,ids:readonly string[]){
      const target=worlds.installed(id);
      const result=await files.components(target,worlds.ui(id),ids);
      worlds.verify(target);
      return result;
    },
    capture({worldId,sessionId,userCharacterId,openingId}:WorldTarget){
      return transaction(()=>{
        const {data}=worlds.content(worldId);
        const user=data.characters.find(c=>c.id===userCharacterId&&c.userSelectable);
        if(!user)throw Error('INVALID_USER_CHARACTER');
        const {revision,...state}=saves.capture(sessionId,worldId);
        return {data,user,openingId,revision,state};
      });
    }};
}
export type WorldRead=ReturnType<typeof createWorldRead>;
export type WorldSnapshot=ReturnType<WorldRead['capture']>;
