import type {MigrationPlan} from '../infra/sqlite/application.js';
import {addPluginPins} from '../platform/plugins/index.js';

export const migrations:MigrationPlan={
  baseline:10,
  current:11,
  steps:[{from:10,to:11,up:addPluginPins}],
};
