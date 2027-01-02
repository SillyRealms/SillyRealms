import type {MigrationPlan} from '../infra/sqlite/application.js';
import {addPluginPins,movePluginPins} from '../platform/plugins/index.js';

export const migrations:MigrationPlan={
  baseline:10,
  current:12,
  steps:[
    {from:10,to:11,up:addPluginPins},
    {from:11,to:12,up:movePluginPins},
  ],
};
