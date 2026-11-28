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
  const mkBot = (side) => ({
    x: cx + side * d + jitter(),
    y: cy + jitter(),
    vx: 0, vy: 0,
    angle: side > 0 ? Math.PI : 0,
    hp: ROBOT.maxHp,
    energy: ROBOT.maxEnergy,
    radius: ROBOT.radius,
    dashCd: 0, fireCd: 0, dashT: -1,
    alive: true,
    strikes: 0,          // sandbox timeout / error count
    damageDealt: 0,
  });
  return {
    cfg, modeName: cfg.mode, mode, arena, rng,
    tick: 0,
    maxTicks: Math.round((cfg.timeLimit ?? mode.timeLimit) * TICK_RATE),
    bots: [mkBot(-flip), mkBot(flip)],
    projectiles: [],
    events: [],
    result: null,
    _edgeWarnCd: [0, 0],
  };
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
    ...(full ? { dashCooldown: r1(Math.max(0, b.dashCd)), fireCooldown: r1(Math.max(0, b.fireCd)) } : {}),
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
    const b = st.bots[i], a = acts[i];
    if (!b.alive) continue;
    b.dashCd -= DT; b.fireCd -= DT;
    b.angle += a.turn * ROBOT.turnRate * DT;
    // normalize angle
    if (b.angle > Math.PI * 2 || b.angle < -Math.PI * 2) b.angle %= Math.PI * 2;
    const thrustCost = Math.abs(a.thrust) * ROBOT.thrustCost * DT;
    if (a.thrust !== 0 && b.energy >= thrustCost) {
      b.energy -= thrustCost;
      b.vx += Math.cos(b.angle) * a.thrust * ROBOT.thrustAccel * DT;
      b.vy += Math.sin(b.angle) * a.thrust * ROBOT.thrustAccel * DT;
    }
    if (a.dash && mode.canDash && b.dashCd <= 0 && b.energy >= ROBOT.dashCost) {
      b.energy -= ROBOT.dashCost;
      b.dashCd = ROBOT.dashCooldown;
      b.dashT = st.tick;
      b.vx += Math.cos(b.angle) * ROBOT.dashImpulse;
      b.vy += Math.sin(b.angle) * ROBOT.dashImpulse;
      emit(st, 'dash', i);
    }
    if (a.fire && mode.canFire && b.fireCd <= 0 && b.energy >= PROJECTILE.cost) {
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
    b.energy = Math.min(ROBOT.maxEnergy, b.energy + ROBOT.energyRegen * DT);
  }

  // --- integrate robots ---
  for (const b of st.bots) {
    const damp = Math.max(0, 1 - ROBOT.damping * DT);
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
      // positional correction (equal mass)
      const pen = (minD - dist) / 2;
      a.x -= nx * pen; a.y -= ny * pen;
      b.x += nx * pen; b.y += ny * pen;
      const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
      const relN = rvx * nx + rvy * ny;
      if (relN < 0) {
        const restitution = 0.35;
        const j = -(1 + restitution) * relN / 2; // equal mass 1
        a.vx -= j * nx; a.vy -= j * ny;
        b.vx += j * nx; b.vy += j * ny;
        const impact = -relN;
        if (impact > 220) emit(st, 'clash', -1, { impact: Math.round(impact) });
        // dash hits
        if (mode.contactDamage) {
          for (let i = 0; i < 2; i++) {
            const atk = st.bots[i], def = st.bots[1 - i];
            if (atk.dashT >= 0 && (st.tick - atk.dashT) * DT <= ROBOT.dashActive && impact > 150) {
              const dmg = 10;
              def.hp -= dmg; atk.damageDealt += dmg;
              emit(st, 'dashHit', i, { damage: dmg });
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
        target.hp -= PROJECTILE.damage;
        st.bots[p.owner].damageDealt += PROJECTILE.damage;
        const n = Math.hypot(p.vx, p.vy) || 1;
        target.vx += (p.vx / n) * PROJECTILE.knockback;
        target.vy += (p.vy / n) * PROJECTILE.knockback;
        emit(st, 'hit', p.owner, { damage: PROJECTILE.damage });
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
