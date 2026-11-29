// ARENA simulation engine — deterministic 2D physics, fixed timestep.
// Used by the Node runner to execute matches and record replays.
// The browser viewer only plays back recorded frames; it never re-simulates.

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

// Deterministic PRNG (mulberry32)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ROBOT = {
  radius: 22,
  mass: 1,
  maxEnergy: 100,
  energyRegen: 20,      // per second
  thrustAccel: 300,     // px/s^2 at |thrust| = 1
  thrustCost: 8,        // energy per second at |thrust| = 1
  turnRate: 3.5,        // rad/s at |turn| = 1
  damping: 1.8,         // linear velocity damping per second
  dashImpulse: 360,     // instant velocity added along facing
  dashCost: 35,
  dashCooldown: 1.2,    // seconds
  dashActive: 0.25,     // seconds after dash counted as "dashing" (for dash hits)
  maxHp: 100,
};

export const PROJECTILE = {
  speed: 500,
  radius: 5,
  damage: 12,
  knockback: 180,       // velocity impulse on hit
  cost: 20,
  cooldown: 0.6,        // seconds
  lifetime: 1.6,        // seconds
};

export const ARM = {
  reach: 50,            // from body surface-ish: hit if dist < myRadius + reach
  arc: Math.PI / 3,     // half-angle of swing cone
  damage: 9,
  knockback: 240,
  cost: 15,
  cooldown: 0.9,
};

export const SHIELD = {
  arc: Math.PI * 0.72,  // half-angle of protected frontal cone (~130deg each side)
  damageFactor: 0.35,
  knockbackFactor: 0.4,
  drain: 12,            // energy per second while guarding
  speedFactor: 0.6,     // thrust effectiveness while guarding
};

// --- customization (build points) ---
export const BUILD_POINTS = 12;
export const UPGRADES = {
  engine:  { cost: 1, max: 4, desc: '推進力 +60/pt' },
  dash:    { cost: 1, max: 4, desc: 'ダッシュ力 +55/pt' },
  regen:   { cost: 1, max: 4, desc: 'エネルギー回復 +4/s/pt' },
  agility: { cost: 1, max: 3, desc: '旋回 +0.8rad/s/pt' },
  bulk:    { cost: 1, max: 4, desc: '質量+0.35・半径+3/pt(押し強いが的が大きい)' },
  light:   { cost: 1, max: 3, desc: '質量-0.18・半径-2/pt(機敏だが押され弱い)' },
  armor:   { cost: 1, max: 4, desc: '最大HP +15/pt' },
};
export const MODULES = {
  blaster: { cost: 3, desc: '弾を撃てる(fire)' },
  arm:     { cost: 4, desc: '近接アーム(swing):リーチ50・強ノックバック' },
  shield:  { cost: 4, desc: '前面シールド(guard):被ダメ/ノックバック大幅減、移動減速' },
  booster: { cost: 3, desc: 'ダッシュCD -0.35s・コスト -8' },
};

// Validate a declared SPEC and return { stats, modules, cost, errors }.
export function buildSpec(spec) {
  const errors = [];
  const stats = {
    radius: ROBOT.radius, mass: ROBOT.mass, maxHp: ROBOT.maxHp,
    maxEnergy: ROBOT.maxEnergy, energyRegen: ROBOT.energyRegen,
    thrustAccel: ROBOT.thrustAccel, thrustCost: ROBOT.thrustCost,
    turnRate: ROBOT.turnRate, damping: ROBOT.damping,
    dashImpulse: ROBOT.dashImpulse, dashCost: ROBOT.dashCost,
    dashCooldown: ROBOT.dashCooldown,
  };
  const modules = { blaster: false, arm: false, shield: false, booster: false };
  let cost = 0;
  if (spec && typeof spec === 'object') {
    const up = spec.upgrades || {};
    for (const [k, v] of Object.entries(up)) {
      const def = UPGRADES[k];
      const n = Math.floor(Number(v));
      if (!def) { errors.push(`unknown upgrade: ${k}`); continue; }
      if (!(n >= 0)) { errors.push(`bad level for ${k}`); continue; }
      if (n > def.max) { errors.push(`${k} exceeds max ${def.max}`); continue; }
      cost += def.cost * n;
      if (k === 'engine') stats.thrustAccel += 60 * n;
      else if (k === 'dash') stats.dashImpulse += 55 * n;
      else if (k === 'regen') stats.energyRegen += 4 * n;
      else if (k === 'agility') stats.turnRate += 0.8 * n;
      else if (k === 'bulk') { stats.mass += 0.35 * n; stats.radius += 3 * n; }
      else if (k === 'light') { stats.mass -= 0.18 * n; stats.radius -= 2 * n; }
      else if (k === 'armor') stats.maxHp += 15 * n;
    }
    for (const m of (Array.isArray(spec.modules) ? spec.modules : [])) {
      const def = MODULES[m];
      if (!def) { errors.push(`unknown module: ${m}`); continue; }
      if (modules[m]) { errors.push(`duplicate module: ${m}`); continue; }
      modules[m] = true;
      cost += def.cost;
    }
  }
  if (spec && spec.upgrades && spec.upgrades.bulk && spec.upgrades.light) {
    errors.push('bulk and light cannot be combined');
  }
  if (cost > BUILD_POINTS) errors.push(`budget exceeded: ${cost}/${BUILD_POINTS}`);
  if (modules.booster) { stats.dashCooldown -= 0.35; stats.dashCost -= 8; }
  return { stats, modules, cost, errors };
}

export const MODES = {
  sumo: {
    label: 'SUMO',
    arena: { w: 640, h: 640, ring: 250 },
    canFire: false,
    canDash: true,
    contactDamage: false,
    timeLimit: 60,      // seconds
  },
  battle: {
    label: 'BATTLE',
    arena: { w: 640, h: 640, ring: 0 },
    canFire: true,
    canDash: true,
    contactDamage: true, // dash hits deal damage
    timeLimit: 90,
  },
};

export function createMatch(cfg) {
  const mode = MODES[cfg.mode];
  if (!mode) throw new Error('unknown mode: ' + cfg.mode);
  const rng = mulberry32(cfg.seed ?? 1);
  const arena = { ...mode.arena, ...(cfg.arena || {}) };
  const cx = arena.w / 2, cy = arena.h / 2;
  // Spawn on a horizontal line, facing each other; flip for fairness across games.
  const d = cfg.spawnDist ?? 140;
  const flip = cfg.flip ? -1 : 1;
  const jitter = () => (rng() - 0.5) * 20;
  const allowSpec = !!cfg.allowSpec;
  const specs = (cfg.specs || [null, null]).map(s => buildSpec(allowSpec ? s : null));
  const mkBot = (side, i) => {
    const { stats, modules } = specs[i];
    return {
      x: cx + side * d + jitter(),
      y: cy + jitter(),
      vx: 0, vy: 0,
      angle: side > 0 ? Math.PI : 0,
      stats, mods: modules,
      hp: stats.maxHp,
      energy: stats.maxEnergy,
      radius: stats.radius,
      mass: stats.mass,
      dashCd: 0, fireCd: 0, swingCd: 0, dashT: -1,
      guarding: false, swingT: -1,
      alive: true,
      strikes: 0,          // sandbox timeout / error count
      damageDealt: 0,
    };
  };
  return {
    cfg, modeName: cfg.mode, mode, arena, rng, allowSpec, specs,
    tick: 0,
    maxTicks: Math.round((cfg.timeLimit ?? mode.timeLimit) * TICK_RATE),
    bots: [mkBot(-flip, 0), mkBot(flip, 1)],
    projectiles: [],
    events: [],
    result: null,
    _edgeWarnCd: [0, 0],
  };
}

// True when `def` is guarding and the attack origin (ax, ay) is inside its
// frontal shield cone.
function isGuardedFrom(def, ax, ay) {
  if (!def.guarding) return false;
  let dAng = Math.atan2(ay - def.y, ax - def.x) - def.angle;
  while (dAng > Math.PI) dAng -= Math.PI * 2;
  while (dAng < -Math.PI) dAng += Math.PI * 2;
  return Math.abs(dAng) < SHIELD.arc;
}

function emit(st, type, who, data) {
  st.events.push({ t: +(st.tick * DT).toFixed(2), type, who, ...(data || {}) });
}

function sanitizeActions(a) {
  if (!a || typeof a !== 'object') a = {};
  const num = (v, lo, hi) => {
    v = typeof v === 'number' && isFinite(v) ? v : 0;
    return Math.max(lo, Math.min(hi, v));
  };
  return {
    thrust: num(a.thrust, -1, 1),
    turn: num(a.turn, -1, 1),
    dash: !!a.dash,
    fire: !!a.fire,
    swing: !!a.swing,
    guard: !!a.guard,
  };
}

// Build the (plain-data) input object given to bot i.
export function botInput(st, i) {
  const me = st.bots[i], foe = st.bots[1 - i];
  const r1 = (v) => Math.round(v * 10) / 10;
  const pick = (b, full) => ({
    x: r1(b.x), y: r1(b.y), vx: r1(b.vx), vy: r1(b.vy),
    angle: Math.round(b.angle * 1000) / 1000,
    hp: Math.round(b.hp), energy: Math.round(b.energy), radius: b.radius,
    mass: Math.round(b.mass * 100) / 100,
    maxHp: b.stats.maxHp,
    modules: Object.keys(b.mods).filter(k => b.mods[k]),
    guarding: !!b.guarding,
    ...(full ? {
      dashCooldown: r1(Math.max(0, b.dashCd)),
      fireCooldown: r1(Math.max(0, b.fireCd)),
      swingCooldown: r1(Math.max(0, b.swingCd)),
    } : {}),
  });
  return {
    tick: st.tick,
    t: r1(st.tick * DT),
    timeLimit: st.maxTicks * DT,
    mode: st.modeName,
    arena: { w: st.arena.w, h: st.arena.h, ring: st.arena.ring, cx: st.arena.w / 2, cy: st.arena.h / 2 },
    rules: { canFire: st.mode.canFire, canDash: st.mode.canDash },
    you: pick(me, true),
    enemy: pick(foe, false),
    projectiles: st.projectiles.map(p => ({
      x: r1(p.x), y: r1(p.y), vx: r1(p.vx), vy: r1(p.vy), mine: p.owner === i,
    })),
  };
}

export function step(st, actionsA, actionsB) {
  if (st.result) return st.result;
  const acts = [sanitizeActions(actionsA), sanitizeActions(actionsB)];
  const { arena, mode } = st;
  const cx = arena.w / 2, cy = arena.h / 2;

  // --- apply controls ---
  for (let i = 0; i < 2; i++) {
    const b = st.bots[i], a = acts[i], S = b.stats;
    if (!b.alive) continue;
    b.dashCd -= DT; b.fireCd -= DT; b.swingCd -= DT;
    // guard (shield module): stance while held, drains energy
    b.guarding = !!(a.guard && b.mods.shield && b.energy > 1);
    if (b.guarding) b.energy -= SHIELD.drain * DT;
    b.angle += a.turn * S.turnRate * DT;
    // normalize angle
    if (b.angle > Math.PI * 2 || b.angle < -Math.PI * 2) b.angle %= Math.PI * 2;
    const thrustCost = Math.abs(a.thrust) * S.thrustCost * DT;
    if (a.thrust !== 0 && b.energy >= thrustCost) {
      b.energy -= thrustCost;
      const eff = b.guarding ? SHIELD.speedFactor : 1;
      b.vx += Math.cos(b.angle) * a.thrust * S.thrustAccel * eff * DT;
      b.vy += Math.sin(b.angle) * a.thrust * S.thrustAccel * eff * DT;
    }
    if (a.dash && mode.canDash && !b.guarding && b.dashCd <= 0 && b.energy >= S.dashCost) {
      b.energy -= S.dashCost;
      b.dashCd = S.dashCooldown;
      b.dashT = st.tick;
      b.vx += Math.cos(b.angle) * S.dashImpulse;
      b.vy += Math.sin(b.angle) * S.dashImpulse;
      emit(st, 'dash', i);
    }
    // melee arm swing
    if (a.swing && b.mods.arm && mode.canMelee !== false && !b.guarding &&
        b.swingCd <= 0 && b.energy >= ARM.cost) {
      b.energy -= ARM.cost;
      b.swingCd = ARM.cooldown;
      b.swingT = st.tick;
      emit(st, 'swing', i);
      const foe = st.bots[1 - i];
      const dx = foe.x - b.x, dy = foe.y - b.y;
      const dist = Math.hypot(dx, dy);
      let dAng = Math.atan2(dy, dx) - b.angle;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      if (dist < b.radius + foe.radius + ARM.reach && Math.abs(dAng) < ARM.arc) {
        const guarded = isGuardedFrom(foe, b.x, b.y);
        const dmg = mode.contactDamage ? Math.round(ARM.damage * (guarded ? SHIELD.damageFactor : 1)) : 0;
        if (dmg > 0) { foe.hp -= dmg; b.damageDealt += dmg; }
        const kb = ARM.knockback * (guarded ? SHIELD.knockbackFactor : 1) / foe.mass;
        const n = dist || 1;
        foe.vx += (dx / n) * kb;
        foe.vy += (dy / n) * kb;
        emit(st, guarded ? 'guardBlock' : 'armHit', i, dmg > 0 ? { damage: dmg } : {});
      }
    }
    if (a.fire && mode.canFire && (!st.allowSpec || b.mods.blaster) && !b.guarding &&
        b.fireCd <= 0 && b.energy >= PROJECTILE.cost) {
      b.energy -= PROJECTILE.cost;
      b.fireCd = PROJECTILE.cooldown;
      const nose = b.radius + PROJECTILE.radius + 2;
      st.projectiles.push({
        x: b.x + Math.cos(b.angle) * nose,
        y: b.y + Math.sin(b.angle) * nose,
        vx: Math.cos(b.angle) * PROJECTILE.speed,
        vy: Math.sin(b.angle) * PROJECTILE.speed,
        owner: i, life: PROJECTILE.lifetime,
      });
      emit(st, 'fire', i);
    }
    b.energy = Math.max(0, Math.min(S.maxEnergy, b.energy + S.energyRegen * DT));
  }

  // --- integrate robots ---
  for (const b of st.bots) {
    const damp = Math.max(0, 1 - b.stats.damping * DT);
    b.vx *= damp; b.vy *= damp;
    b.x += b.vx * DT; b.y += b.vy * DT;
  }

  // --- robot-robot collision ---
  {
    const [a, b] = st.bots;
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy), minD = a.radius + b.radius;
    if (dist > 0 && dist < minD) {
      const nx = dx / dist, ny = dy / dist;
      // positional correction (mass-weighted)
      const wa = b.mass / (a.mass + b.mass), wb = a.mass / (a.mass + b.mass);
      const pen = minD - dist;
      a.x -= nx * pen * wa; a.y -= ny * pen * wa;
      b.x += nx * pen * wb; b.y += ny * pen * wb;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
      const relN = rvx * nx + rvy * ny;
      if (relN < 0) {
        const restitution = 0.35;
        const j = -(1 + restitution) * relN / (1 / a.mass + 1 / b.mass);
        a.vx -= (j / a.mass) * nx; a.vy -= (j / a.mass) * ny;
        b.vx += (j / b.mass) * nx; b.vy += (j / b.mass) * ny;
        const impact = -relN;
        if (impact > 220) emit(st, 'clash', -1, { impact: Math.round(impact) });
        // dash hits
        if (mode.contactDamage) {
          for (let i = 0; i < 2; i++) {
            const atk = st.bots[i], def = st.bots[1 - i];
            if (atk.dashT >= 0 && (st.tick - atk.dashT) * DT <= ROBOT.dashActive && impact > 150) {
              const guarded = isGuardedFrom(def, atk.x, atk.y);
              const dmg = Math.round(10 * (guarded ? SHIELD.damageFactor : 1));
              def.hp -= dmg; atk.damageDealt += dmg;
              emit(st, guarded ? 'guardBlock' : 'dashHit', i, { damage: dmg });
            }
          }
        }
      }
    }
  }

  // --- projectiles ---
  for (const p of st.projectiles) {
    p.x += p.vx * DT; p.y += p.vy * DT; p.life -= DT;
    if (p.x < 0 || p.x > arena.w || p.y < 0 || p.y > arena.h) p.life = 0;
    const target = st.bots[1 - p.owner];
    if (p.life > 0 && target.alive) {
      const d = Math.hypot(target.x - p.x, target.y - p.y);
      if (d < target.radius + PROJECTILE.radius) {
        const guarded = isGuardedFrom(target, p.x - p.vx * DT, p.y - p.vy * DT);
        const dmg = Math.round(PROJECTILE.damage * (guarded ? SHIELD.damageFactor : 1));
        target.hp -= dmg;
        st.bots[p.owner].damageDealt += dmg;
        const n = Math.hypot(p.vx, p.vy) || 1;
        const kb = PROJECTILE.knockback * (guarded ? SHIELD.knockbackFactor : 1) / target.mass;
        target.vx += (p.vx / n) * kb;
        target.vy += (p.vy / n) * kb;
        emit(st, guarded ? 'guardBlock' : 'hit', p.owner, { damage: dmg });
        p.life = 0;
      }
    }
  }
  st.projectiles = st.projectiles.filter(p => p.life > 0);

  // --- arena bounds ---
  if (st.arena.ring > 0) {
    // sumo: ring out when robot center leaves the ring
    for (let i = 0; i < 2; i++) {
      const b = st.bots[i];
      if (!b.alive) continue;
      const d = Math.hypot(b.x - cx, b.y - cy);
      st._edgeWarnCd[i] -= DT;
      if (d > st.arena.ring) {
        b.alive = false;
        emit(st, 'out', i);
      } else if (d > st.arena.ring - 45 && st._edgeWarnCd[i] <= 0) {
        emit(st, 'edge', i);
        st._edgeWarnCd[i] = 1.5;
      }
    }
  } else {
    // battle: walls
    for (const b of st.bots) {
      const r = b.radius, rest = 0.5;
      if (b.x < r) { b.x = r; if (b.vx < 0) b.vx = -b.vx * rest; }
      if (b.x > arena.w - r) { b.x = arena.w - r; if (b.vx > 0) b.vx = -b.vx * rest; }
      if (b.y < r) { b.y = r; if (b.vy < 0) b.vy = -b.vy * rest; }
      if (b.y > arena.h - r) { b.y = arena.h - r; if (b.vy > 0) b.vy = -b.vy * rest; }
    }
  }

  // --- KO ---
  for (let i = 0; i < 2; i++) {
    const b = st.bots[i];
    if (b.alive && b.hp <= 0) {
      b.hp = 0; b.alive = false;
      emit(st, 'ko', i);
    }
  }

  st.tick++;

  // --- result ---
  const [a, b] = st.bots;
  if (!a.alive || !b.alive) {
    const winner = !a.alive && !b.alive ? -1 : (a.alive ? 0 : 1);
    const reason = st.arena.ring > 0 ? 'ringout' : 'ko';
    st.result = { winner, reason, ticks: st.tick };
  } else if (st.tick >= st.maxTicks) {
    let winner = -1;
    if (st.arena.ring > 0) {
      // sumo judge: closer to center wins (margin required)
      const da = Math.hypot(a.x - cx, a.y - cy), db = Math.hypot(b.x - cx, b.y - cy);
      if (Math.abs(da - db) > 15) winner = da < db ? 0 : 1;
    } else {
      if (a.hp !== b.hp) winner = a.hp > b.hp ? 0 : 1;
    }
    st.result = { winner, reason: 'timeout', ticks: st.tick };
  }
  if (st.result) emit(st, 'end', st.result.winner, { reason: st.result.reason });
  return st.result;
}
