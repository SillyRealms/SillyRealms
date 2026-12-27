import {CardError,validateCard,type WorldCard} from './validation.js';
import {WorldError} from './error.js';
import {supportsWorldCard} from './world-card-version.js';
export type {WorldCard} from './validation.js';
export type Content=WorldCard['data'];

export function parseCard(raw:unknown):WorldCard {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new CardError('$','Expected a world card');
  const version=(raw as Record<string,unknown>).specVersion;
  if(typeof version!=='string'||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw new CardError('$.specVersion','Expected a major.minor string');
  if(!supportsWorldCard(version))throw new WorldError('WORLD_SPEC_UNSUPPORTED');
  return validateCard(raw);
}

export function parseCardBytes(bytes:Uint8Array):WorldCard {
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new CardError('$', 'Invalid UTF-8 JSON'); }
  return parseCard(raw);
}
