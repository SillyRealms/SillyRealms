export const WORLD_CARD_VERSION = '1.1' as const;
export function supportsWorldCard(version:unknown){
  return version===WORLD_CARD_VERSION;
}
