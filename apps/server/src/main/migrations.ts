import type {MigrationPlan} from '../infra/sqlite/application.js';

export const migrations:MigrationPlan={
  baseline:10,
  current:10,
  steps:[],
};
