import type {Content} from '../content/card.js';
import type {WorldStore} from '../store/index.js';

export function checkReplacement(store:WorldStore,id:string,next:Content){
  const {data:current}=store.worlds.content(id);
  const linked=store.saves.characters(id);
  const openings=new Map(next.openings.map(o=>[o.id,o]));
  const selectable=new Set(next.characters.filter(c=>c.userSelectable).map(c=>c.id));
  for(const {userCharacterId,openingId} of linked) {
    const opening=openings.get(openingId);
    if(!selectable.has(userCharacterId)||!opening||opening.userCharacterIds&&!opening.userCharacterIds.includes(userCharacterId))
      throw Error('WORLD_UPDATE_INCOMPATIBLE');
  }
  for(const scope of ['global','session','run'] as const){
    if(scope!=='global'&&!linked.length) continue;
    const old=current.state?.[scope]??[];
    const roots=new Map(next.state?.[scope]?.map(r=>[r.id,r]));
    if(roots.size!==old.length) throw Error('WORLD_UPDATE_INCOMPATIBLE');
    for(const field of old){
      const n=roots.get(field.id);
      if(!n||n.type!==field.type||(n.min??-Infinity)>(field.min??-Infinity)||(n.max??Infinity)<(field.max??Infinity))
        throw Error('WORLD_UPDATE_INCOMPATIBLE');
    }
  }
}
