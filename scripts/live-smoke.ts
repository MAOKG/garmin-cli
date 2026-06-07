import { createDefaultDeps } from '../src/runtime/default-deps.js';

if (process.env.GARMIN_CLI_LIVE !== '1') {
  throw new Error('Set GARMIN_CLI_LIVE=1 to run live Garmin smoke checks.');
}

const deps = createDefaultDeps();
const today = await deps.useCases.getTodayContext();
console.log(
  JSON.stringify({
    ok: true,
    command: 'live-smoke',
    generatedAt: new Date().toISOString(),
    data: today
  })
);
