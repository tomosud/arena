// Validate a bot file: size, forbidden tokens, loads, SPEC budget, and survives
// a full match against a trainer without sandbox strikes.
// Usage: node runner/validate.js <bot.js> [--mode sumo] [--spec]

import { loadBot } from './sandbox.js';
import { runMatch } from './match.js';
import { buildSpec, BUILD_POINTS } from '../engine/sim.js';

const file = process.argv[2];
const mode = process.argv.includes('--mode') ? process.argv[process.argv.indexOf('--mode') + 1] : 'sumo';
const allowSpec = process.argv.includes('--spec');
if (!file) { console.error('usage: node runner/validate.js <bot.js> [--mode sumo] [--spec]'); process.exit(1); }

try {
  const bot = loadBot(file, 'candidate');
  console.log(`OK load: NAME="${bot.name}" (${bot.bytes} bytes)`);
  if (allowSpec) {
    const s = buildSpec(bot.spec);
    if (s.errors.length) { console.error('INVALID SPEC: ' + s.errors.join('; ')); process.exit(1); }
    const mods = Object.keys(s.modules).filter(k => s.modules[k]);
    console.log(`OK spec: cost ${s.cost}/${BUILD_POINTS}, modules [${mods.join(', ')}], radius ${s.stats.radius}, maxHp ${s.stats.maxHp}`);
  }
  const { digest } = runMatch({
    mode, seed: 7, botA: file, botB: 'bots/round0/trainer_rush.js',
    idA: 'candidate', idB: 'trainer', matchId: 'validate', allowSpec,
  });
  const strikes = digest.stats[0].sandboxStrikes;
  console.log(`OK match: finished (${digest.result.reason}, ${digest.time}s), sandbox strikes: ${strikes}`);
  if (strikes > 0) { console.error('WARN: bot threw or timed out during the match'); process.exit(2); }
} catch (e) {
  console.error('INVALID: ' + e.message);
  process.exit(1);
}
