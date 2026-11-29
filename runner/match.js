// Match runner library — executes a match between two sandboxed bots and
// produces a replay JSON (frames at 30fps + event log) plus a digest used for
// commentary writing and player feedback.

import { createMatch, step, botInput, DT } from '../engine/sim.js';
import { loadBot } from './sandbox.js';

const FRAME_SKIP = 2; // record every 2nd tick -> 30fps

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

export function runMatch(opts) {
  // opts: { mode, seed, flip, botA, botB, idA, idB, round, matchId, timeLimit }
  const botA = loadBot(opts.botA, opts.idA || 'alpha');
  const botB = loadBot(opts.botB, opts.idB || 'beta');
  const st = createMatch({
    mode: opts.mode, seed: opts.seed ?? 1, flip: !!opts.flip,
    timeLimit: opts.timeLimit,
    allowSpec: !!opts.allowSpec,
    specs: [botA.spec, botB.spec],
  });
  const frames = [];
  let result = null;
  while (!result) {
    if (st.tick % FRAME_SKIP === 0) frames.push(recordFrame(st));
    const aA = botA.update(botInput(st, 0));
    const aB = botB.update(botInput(st, 1));
    result = step(st, aA, aB);
  }
  frames.push(recordFrame(st)); // final frame
  // attach sandbox trouble to events
  for (const [i, bot] of [[0, botA], [1, botB]].values()) {
    if (bot.strikes > 0) {
      st.events.push({ t: 0, type: 'strikes', who: i, count: bot.strikes, error: bot.lastError });
    }
  }
  const replay = {
    meta: {
      format: 2,
      mode: st.modeName,
      round: opts.round ?? 0,
      matchId: opts.matchId || 'match',
      seed: opts.seed ?? 1,
      flip: !!opts.flip,
      arena: st.arena,
      fps: 60 / FRAME_SKIP,
      bots: [botA, botB].map((bot, i) => ({
        id: bot.id, name: bot.name, catchphrase: bot.catchphrase, bytes: bot.bytes,
        radius: st.bots[i].stats.radius,
        maxHp: st.bots[i].stats.maxHp,
        modules: Object.keys(st.bots[i].mods).filter(k => st.bots[i].mods[k]),
        spec: st.allowSpec ? bot.spec : null,
        specCost: st.specs[i].cost,
      })),
      result: { ...result, time: r1(result.ticks * DT) },
    },
    frames,
    events: st.events,
  };
  return { replay, result: replay.meta.result, digest: makeDigest(replay, st) };
}

function recordFrame(st) {
  const f = [];
  for (const b of st.bots) {
    f.push(r1(b.x), r1(b.y), r2(b.angle), Math.round(b.hp), Math.round(b.energy),
      (b.guarding ? 1 : 0));
  }
  f.push(st.projectiles.length);
  for (const p of st.projectiles) f.push(r1(p.x), r1(p.y));
  return f;
}

function makeDigest(replay, st) {
  const ev = replay.events;
  const count = (type, who) => ev.filter(e => e.type === type && (who === undefined || e.who === who)).length;
  const names = replay.meta.bots.map(b => `${b.id}(${b.name})`);
  const [a, b] = st.bots;
  return {
    result: replay.meta.result,
    winnerId: replay.meta.result.winner < 0 ? null : replay.meta.bots[replay.meta.result.winner].id,
    time: replay.meta.result.time,
    bots: names,
    stats: replay.meta.bots.map((bot, i) => ({
      id: bot.id,
      dashes: count('dash', i),
      shots: count('fire', i),
      swings: count('swing', i),
      hits: count('hit', i) + count('dashHit', i) + count('armHit', i),
      blockedByEnemyGuard: count('guardBlock', i),
      edgeWarnings: count('edge', i),
      damageDealt: Math.round(st.bots[i].damageDealt),
      finalHp: Math.round(st.bots[i].hp),
      finalEnergy: Math.round(st.bots[i].energy),
      sandboxStrikes: ev.find(e => e.type === 'strikes' && e.who === i)?.count || 0,
    })),
    clashes: count('clash'),
    timeline: ev.filter(e => e.type !== 'edge').slice(0, 120),
  };
}
