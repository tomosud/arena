// Player practice tool — run your bot against a training bot (or any bot)
// without writing replay files. Prints the match digest.
// Usage: node runner/practice.js <yourBot.js> [opponent.js] [--mode sumo] [--seed 42]

import { runMatch } from './match.js';

const argv = process.argv.slice(2);
const files = argv.filter(a => !a.startsWith('--'));
const flag = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 ? argv[i + 1] : dflt;
};
if (files.length < 1) {
  console.error('usage: node runner/practice.js <yourBot.js> [opponent.js] [--mode sumo] [--seed 42]');
  process.exit(1);
}
const me = files[0];
const foe = files[1] || 'bots/round0/trainer_rush.js';

const { digest } = runMatch({
  mode: flag('mode', 'sumo'),
  seed: Number(flag('seed', 42)),
  botA: me, botB: foe,
  idA: 'you', idB: 'opponent',
  matchId: 'practice',
  allowSpec: argv.includes('--spec'),
});
console.log(JSON.stringify(digest, null, 1));
