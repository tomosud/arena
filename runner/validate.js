// Validate a bot file: size, forbidden tokens, loads, and survives 120 sample
// ticks against a trainer without sandbox strikes.
// Usage: node runner/validate.js <bot.js> [--mode sumo]

import { loadBot } from './sandbox.js';
import { runMatch } from './match.js';

const file = process.argv[2];
const mode = process.argv.includes('--mode') ? process.argv[process.argv.indexOf('--mode') + 1] : 'sumo';
if (!file) { console.error('usage: node runner/validate.js <bot.js> [--mode sumo]'); process.exit(1); }

try {
  const bot = loadBot(file, 'candidate');
  console.log(`OK load: NAME="${bot.name}" (${bot.bytes} bytes)`);
  const { digest } = runMatch({
    mode, seed: 7, botA: file, botB: 'bots/round0/trainer_rush.js',
    idA: 'candidate', idB: 'trainer', matchId: 'validate',
  });
  const strikes = digest.stats[0].sandboxStrikes;
  console.log(`OK match: finished (${digest.result.reason}, ${digest.time}s), sandbox strikes: ${strikes}`);
  if (strikes > 0) { console.error('WARN: bot threw or timed out during the match'); process.exit(2); }
} catch (e) {
  console.error('INVALID: ' + e.message);
  process.exit(1);
}
