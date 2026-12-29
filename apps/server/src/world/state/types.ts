import type {Json as JsonValue} from './schema/definition.js';
import type { StoredScope,StateScope } from './schema/definition.js';

export type StateQueryRow = { path: string; value?: JsonValue };
export type StateUpdate = { path: string; value: JsonValue };
export type PreparedStatePatch<T> = { snapshot: T; changed: boolean };

/** Transport-neutral field results matching the creator SDK's state contract. */
export type StateWriteResult = {
  path: string;
  scope: StateScope;
  stateScope?: StateScope;
  statePath?: string;
  rulePath?: string;
} & (
  { success: true; errorCode: null; errorMessage: '' } |
  { success: false; errorCode: string; errorMessage: string }
);

/** Effective scope change; path === '' replaces the entire normalized object snapshot. */
export type StateEvent = {
  event: 'state.changed';
  data: {path:string;value:JsonValue} & ({scope:StoredScope}|{scope:'run';threadId:string;runId:string});
};
