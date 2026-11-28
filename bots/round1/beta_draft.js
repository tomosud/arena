// ARENA Round 1 (SUMO) — player BETA draft
// Concept: own the center, read the opponent's dash (a ~35 energy drop in one
// tick = dash fired), meet it head-on or slip aside, and strike only when the
// opponent cannot answer (cooldown / no energy / looking away / back to the edge).
const NAME = "ベータ 不動明王";
const CATCHPHRASE = "動かざること山の如し。動く時は、相手が止まった時だ。";

let pE = null, foeReady = 0, myDashT = -9, probeOpen = false, cOk = 1, cNo = 0, stall = 0, minDashE = 100, nDash = 0, rdYes = 1, rdNo = 0, mode = 0, dodgeT = -9;

function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
// distance from (x,y) along unit (ux,uy) to the ring edge
function edgeRun(x, y, ux, uy, cx, cy, R) {
  const px = x - cx, py = y - cy;
  const b = px * ux + py * uy, c = px * px + py * py - R * R;
  return -b + Math.sqrt(Math.max(0, b * b - c));
}

function update(input) {
  const me = input.you, foe = input.enemy, t = input.t;
  const cx = input.arena.cx, cy = input.arena.cy, R = input.arena.ring || 250;
  if (input.tick === 0) { pE = null; foeReady = 0; myDashT = -9; probeOpen = false; cOk = 1; cNo = 0; stall = 0; minDashE = 100; nDash = 0; rdYes = 1; rdNo = 0; mode = 0; dodgeT = -9; }

  // --- read the opponent ---
  let foeDashed = false;
  if (pE !== null && pE - foe.energy > 25) { foeDashed = true; foeReady = t + 1.2; minDashE = Math.min(minDashE, pE); nDash++; }
  // did the enemy answer my last dash? (learn whether it counters)
  if (probeOpen) {
    if (foeDashed) { cOk++; probeOpen = false; }
    else if (t - myDashT > 0.2) { cNo++; probeOpen = false; }
  }
  pE = foe.energy;
  const foeThr = nDash >= 3 ? Math.max(35, minDashE - 8) : 35;
  const foeCanDash = t >= foeReady && foe.energy >= foeThr;
  // can I afford a dash and still have a counter ready before the enemy can dash?
  const spare = Math.max(0, (70 - me.energy) / 12) <= Math.max(foeReady - t, (foeThr - foe.energy) / 12) + 0.4 ||
    (nDash <= 1 && t > 4) || cOk / (cOk + cNo) <= 0.4;

  const dx = foe.x - me.x, dy = foe.y - me.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist, uy = dy / dist;
  const toFoe = Math.atan2(dy, dx);
  const diff = wrap(toFoe - me.angle);
  const foeLook = Math.abs(wrap(toFoe + Math.PI - foe.angle)); // 0 = enemy faces me
  const foeIn = -(foe.vx * ux + foe.vy * uy);                  // enemy speed toward me
  const close = foeIn + (me.vx * ux + me.vy * uy);
  const myR = Math.hypot(me.x - cx, me.y - cy);
  const foeR = Math.hypot(foe.x - cx, foe.y - cy) || 1;
  const myDash = me.dashCooldown <= 0 && me.energy >= 35;
  const foeRoom = edgeRun(foe.x, foe.y, ux, uy, cx, cy, R);   // enemy's room if I push
  const pushOut = ((foe.x - cx) * ux + (foe.y - cy) * uy) / foeR; // 1 = straight outward
  const foeCounter = foeCanDash && foeLook < 0.8 && cOk / (cOk + cNo) > 0.4;
  const aligned = Math.abs(diff);
  // judge: am I behind on distance-to-center (or not clearly ahead)?
  const losing = myR > foeR - 15 && (stall > 6 || t > input.timeLimit - 15);

  let heading = toFoe, thrust = 0, dash = false;
  // learn the enemy's style: does it dash from range, or walk into contact?
  if (foeDashed && dist > 80) rdYes++;
  if (dist < 60 && mode === 1) rdNo++;
  if (dist < 60 || foeDashed) mode = 0;

  if ((foeDashed || foeIn > 280) && close > 200 && dist < 240) {
    // ---- incoming dash: meet it head-on, or slip aside if side-on ----
    if (aligned < 0.35) { thrust = 1; dash = myDash; }
    else if (aligned < 1.9 && edgeRun(me.x, me.y, Math.cos(me.angle), Math.sin(me.angle), cx, cy, R) > 130) { heading = me.angle; thrust = 1; dash = myDash; if (dash) dodgeT = t; }
    else thrust = Math.cos(diff);
  } else if (dist < 58) {
    // ---- contact: lean in, slap (contact dash) when it can't be answered ----
    thrust = 1;
    stall += 1 / 60;
    if (myDash && aligned < 0.3 &&
        (foeRoom < 90 || (losing && stall > 2.5 && t - myDashT > 2.5 && (myR > foeR || pushOut > -0.2)) || (spare && (!foeCounter || (foe.energy < me.energy - 30 && (pushOut > 0 || myR > foeR + 10)) ||
         (stall > 3 && t - myDashT > 3 && (pushOut > -0.2 || myR > foeR))))))   // probe: does it answer?
      dash = true;
  } else if (foeCanDash && foeLook < 0.6 && myDash && dist > 95 && dist < 330 &&
             rdYes / (rdYes + rdNo) > 0.34 && myR < 110) {
    // ---- matador stance: the enemy is lined up to dash -> stand side-on,
    //      ready to slip the charge and let it fly past ----
    const cAng = Math.atan2(cy - me.y, cx - me.x);
    const p1 = toFoe + Math.PI / 2, p2 = toFoe - Math.PI / 2;
    heading = myR < 25 ? (Math.abs(wrap(p1 - me.angle)) < Math.abs(wrap(p2 - me.angle)) ? p1 : p2)
                       : (Math.abs(wrap(p1 - cAng)) < Math.abs(wrap(p2 - cAng)) ? p1 : p2);
    // hold near the center using thrust along the facing
    thrust = clamp(((cx - me.x) * Math.cos(me.angle) + (cy - me.y) * Math.sin(me.angle)) / 60, -0.6, 0.6);
    mode = 1;
  } else {
    // ---- strike from range ----
    if (myDash && aligned < 0.16 && dist < 150 &&
        ((spare && !foeCounter && (pushOut > 0.1 || foeRoom < 150)) || foeRoom < 70)) {
      dash = true; thrust = 1;
    } else if (!foeCounter && dist < 330) {
      // window open: hunt, approaching from the center side when there is room
      let tx = foe.x, ty = foe.y;
      if (dist > 110) { tx += (cx - foe.x) / foeR * 50; ty += (cy - foe.y) / foeR * 50; }
      heading = Math.atan2(ty - me.y, tx - me.x);
      thrust = Math.abs(wrap(heading - me.angle)) < 0.6 ? 1 : 0.3;
    } else {
      // enemy is armed: hold a spot just inside of it on the center line
      const k = Math.min(45, foeR * 0.3) / foeR;
      const gx = cx + (foe.x - cx) * k, gy = cy + (foe.y - cy) * k;
      const gdx = gx - me.x, gdy = gy - me.y, gd = Math.hypot(gdx, gdy);
      const gAng = Math.atan2(gdy, gdx);
      if (dist < 230 || gd < 30) {
        // watch the enemy; adjust only along my facing
        heading = toFoe;
        thrust = clamp(Math.cos(wrap(gAng - me.angle)) * gd / 40, -1, 1);
        // more central than the enemy and the clock favors me: sit tight
        if (myR + 20 < foeR && gd < 60) thrust *= 0.5;
        // the enemy owns the center: walk in and make it act
        if (myR > foeR + 10 && dist > 100) thrust = Math.max(thrust, 0.6);
      } else {
        heading = gAng;
        thrust = Math.abs(wrap(gAng - me.angle)) < 0.7 ? clamp(gd / 50, 0.3, 1) : 0.1;
      }
    }
  }

  // ---- after a slip: brake so the dodge does not carry me to the edge ----
  if (t - dodgeT < 0.55 && !dash) {
    const vf = me.vx * Math.cos(me.angle) + me.vy * Math.sin(me.angle);
    if (vf > 60) thrust = -1;
  }
  // ---- edge emergency: drifting out -> fight back toward the center ----
  const vOut = ((me.x - cx) * me.vx + (me.y - cy) * me.vy) / (myR || 1);
  if (myR > R - 75 && vOut > 30 && !dash) {
    const back = Math.atan2(cy - me.y, cx - me.x);
    const al = Math.cos(wrap(back - me.angle));
    if (dist > 58 || al > 0.3) heading = al >= -0.2 ? back : back + Math.PI;
    thrust = al >= -0.2 ? 1 : -1;
    if (myDash && al > 0.85 && vOut > 140) dash = true;
  }
  if (dash && myDash) {
    myDashT = t;
    probeOpen = foeCanDash && foeLook < 0.8 && dist < 200;
  }
  if (dist > 120) stall = 0;

  return { thrust: clamp(thrust, -1, 1), turn: clamp(wrap(heading - me.angle) * 4, -1, 1), dash, fire: false };
}
