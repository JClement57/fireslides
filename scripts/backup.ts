import { backUp, fail } from './common.ts';

const path = backUp('manual') ?? fail('There is no database to back up yet.');
console.log(`Saved a copy of everything to:\n${path}`);
