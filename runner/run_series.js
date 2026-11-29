// Run a best-of-N series (default 3) and write replay JSONs.
// Usage:
//   node runner/run_series.js --mode sumo --round 1 --a bots/round1/alpha.js --b bots/round1/beta.js \
//     [--games 3] [--seed 100] [--out replays] [--tag ""] [--single]
// Writes replays/r{round}m{i}{tag}.json and prints a series digest (JSON) to stdout.

import fs from 'node:fs';
import path from 'node:path';
import { runMatch } from './match.js';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i];
  if (k.startsWith('--')) {
    const key = k.slice(2);
    const next = process.argv[i + 1];
    if (!next || next.startsWith('--')) { args[key] = true; } else { args[key] = next; i++; }
  }
}

const mode = args.mode || 'sumo';
const round = Number(args.round ?? 0);
const games = args.single ? 1 : Number(args.games ?? 3);
const baseSeed = Number(args.seed ?? (1000 + round * 100));
const outDir = args.out || 'replays';
const tag = args.tag || '';
const needWins = Math.floor(games / 2) + 1;

fs.mkdirSync(outDir, { recursive: true });

const wins = { 0: 0, 1: 0, draw: 0 };
const series = [];
for (let g = 0; g < games; g++) {
  const matchId = `r${round}m${g + 1}${tag}`;
  const { replay, result, digest } = runMatch({
    mode, round, matchId,
    seed: baseSeed + g * 7,
    flip: g % 2 === 1,
    botA: args.a, botB: args.b,
    idA: args.idA || 'alpha', idB: args.idB || 'beta',
    timeLimit: args.time ? Number(args.time) : undefined,
    allowSpec: !!args.spec,
  });
  const file = path.join(outDir, `${matchId}.json`);
  fs.writeFileSync(file, JSON.stringify(replay));
  if (result.winner === 0) wins[0]++; else if (result.winner === 1) wins[1]++; else wins.draw++;
  series.push({ matchId, file: file.replace(/\\/g, '/'), digest });
  if (!args.single && (wins[0] === needWins || wins[1] === needWins)) break;
}

const seriesWinner = wins[0] > wins[1] ? 0 : wins[1] > wins[0] ? 1 : -1;
console.log(JSON.stringify({
  round, mode, games: series.length,
  score: { [args.idA || 'alpha']: wins[0], [args.idB || 'beta']: wins[1], draw: wins.draw },
  seriesWinner: seriesWinner < 0 ? null : (seriesWinner === 0 ? (args.idA || 'alpha') : (args.idB || 'beta')),
  matches: series,
}, null, 1));
