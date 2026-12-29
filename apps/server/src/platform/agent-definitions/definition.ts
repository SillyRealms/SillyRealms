import {parseDefinition,type AgentDefinition} from '../agent/definition.js';
export type Preset=AgentDefinition;

export function parsePreset(raw:unknown):Preset{
  const version=raw&&typeof raw==='object'&&'specVersion' in raw?raw.specVersion:undefined;
  if(typeof version==='string'&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)&&version!=='1.1')
    throw Error('PRESET_SPEC_UNSUPPORTED');
  return parseDefinition(raw);
}
