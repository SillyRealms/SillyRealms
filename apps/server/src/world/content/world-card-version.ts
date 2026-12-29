export const WORLD_CARD_VERSION = '1.0' as const;
export function supportsWorldCard(version:unknown){
  return version===WORLD_CARD_VERSION;
}
