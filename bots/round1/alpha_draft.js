// ARENA Round 1 (SUMO) — alpha draft "ヨコヅナ・アルファ"
// 方針: 相手の「土俵中心側」を取って外向きに押す。ダッシュは相手が反撃できない瞬間
// (ダッシュ直後/エネルギー不足/よそ見)か、俵際の決め手、そして時間切れ直前の一押しにだけ使う。
const NAME = "ヨコヅナ・アルファ";
const CATCHPHRASE = "土俵の真ん中は、俺の席だ。";

// tuned by self-play hill-climbing against a pool of sparring bots
const FIN_ROOM = 140, FIN_COS = 0.8, FIN_E = 66;      // finisher: foe this close to the rim
const PUN_COS = 0.9;                                    // punish: foe can't dash back
const CR_ROOM = 110, CR_DANGER = 0.2, CR_BIAS = 0.22, CR_CLOSE = 121; // edge crisis
const IN_CLOSE = 240, IN_DIST = 106, IN_DANGER = -0.22, IN_ROOM = 73; // incoming charge
const CS_COS = 0.39, CS_DIST = 147, D_DIST = 104;     // center-side push / dash range
const C_S1 = 42, C_S2 = 95, C_CLAMP = 0.9;             // circling around the foe
const END_T = 0.91, SAFE_K = 150;

let pfv = null, foeDashT = -9;

function wrap(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function update(I) {
  const me = I.you, fo = I.enemy, A = I.arena, R = A.ring, cx = A.cx, cy = A.cy, t = I.t;
  // --- read the enemy's dash (velocity jump along its facing); cooldowns are hidden ---
  let foeDashedNow = false;
  if (pfv) {
    const dvx = fo.vx - pfv.x, dvy = fo.vy - pfv.y;
    if (dvx * Math.cos(fo.angle) + dvy * Math.sin(fo.angle) > 260) { foeDashT = t; foeDashedNow = true; }
  }
  pfv = { x: fo.vx, y: fo.vy };
  const foeCanDash = fo.energy >= 35 && t - foeDashT > 1.15;

  const dx = fo.x - me.x, dy = fo.y - me.y, dist = Math.hypot(dx, dy) || 1;
  const ex = dx / dist, ey = dy / dist;                // me -> foe
  const rMe = Math.hypot(me.x - cx, me.y - cy), rFo = Math.hypot(fo.x - cx, fo.y - cy);
  let ux = ex, uy = ey, mx = -ex, my = -ey;
  if (rFo > 8) { ux = (fo.x - cx) / rFo; uy = (fo.y - cy) / rFo; }   // outward through foe
  if (rMe > 8) { mx = (me.x - cx) / rMe; my = (me.y - cy) / rMe; }   // outward through me
  let cosA = ex * ux + ey * uy;                        // 1 = my push drives foe straight out
  if (rFo < 45 && rMe < rFo + 30) cosA = Math.max(cosA, 0.6);
  const danger = -(ex * mx + ey * my);                 // 1 = foe's push drives me straight out
  const angTo = Math.atan2(dy, dx);
  const faceErr = wrap(angTo - me.angle);
  const facing = Math.abs(faceErr) < 0.3;
  const close = -((fo.vx - me.vx) * ex + (fo.vy - me.vy) * ey);      // closing speed
  const foeFacesMe = Math.abs(wrap(angTo + Math.PI - fo.angle)) < 0.5;
  const canDash = me.dashCooldown <= 0 && me.energy >= 35;
  const room = R - rFo, myRoom = R - rMe;
  const contact = dist < 52;
  // would a dash along my facing carry me out if it whiffs?
  const outward = Math.cos(me.angle) * mx + Math.sin(me.angle) * my;
  const dashSafe = myRoom - outward * SAFE_K > 25 || room < 45;
  // which way to circle around the foe to reach its center side
  const phMe = Math.atan2(-ey, -ex);
  const dPh = wrap(Math.atan2(-uy, -ux) - phMe);
  // last second: one more shove unless I'm already clearly closer to the center
  const endgame = t > I.timeLimit - END_T && rMe > rFo - 25;

  let heading = angTo, thrust = 1, dash = false;

  if (myRoom < CR_ROOM && danger > CR_DANGER && dist < 120) {
    // --- crisis at the rim: brace square-on, slip the pair sideways, counter any shove ---
    heading = angTo - (dPh >= 0 ? 1 : -1) * CR_BIAS;
    if (canDash && Math.abs(faceErr) < 0.5 && (foeDashedNow || close > CR_CLOSE || (myRoom < 45 && contact))) dash = true;
    if (Math.abs(wrap(heading - me.angle)) > 1.2) thrust = 0.3;
  } else if (!contact && dist < 140 && foeFacesMe && (close > IN_CLOSE || foeDashedNow)) {
    // --- incoming charge: meet it head-on unless I can comfortably absorb it ---
    if (facing && canDash && dist < IN_DIST && (danger > IN_DANGER || myRoom < IN_ROOM)) dash = true;
  } else if (cosA > CS_COS && dist < CS_DIST) {
    // --- on the center side: push, strike only when it pays ---
    thrust = Math.abs(faceErr) < 0.7 ? 1 : 0.4;
    const punish = (!foeCanDash || !foeFacesMe) && cosA > PUN_COS;
    const finisher = room < FIN_ROOM && cosA > FIN_COS && (me.energy >= FIN_E || !foeCanDash || room < 35);
    const counter = foeDashedNow && contact && danger > -0.5;
    if (facing && canDash && dist < D_DIST && dashSafe && (punish || finisher || counter || (endgame && cosA > 0.3))) dash = true;
  } else {
    // --- circle around the foe toward its center side (slide along it in contact) ---
    const S = dist < 70 ? C_S1 : C_S2;
    const ph = phMe + clamp(dPh, -C_CLAMP, C_CLAMP);
    let wx = fo.x + Math.cos(ph) * S, wy = fo.y + Math.sin(ph) * S;
    const wr = Math.hypot(wx - cx, wy - cy), lim = R - 60;
    if (wr > lim) { wx = cx + (wx - cx) * lim / wr; wy = cy + (wy - cy) * lim / wr; }
    const wdx = wx - me.x, wdy = wy - me.y, wd = Math.hypot(wdx, wdy);
    heading = Math.atan2(wdy, wdx);
    const he = wrap(heading - me.angle);
    thrust = Math.abs(he) < 0.9 ? Math.min(1, 0.3 + wd / 50) : 0.15;
    if (contact && canDash && facing && foeDashedNow) dash = true;
  }

  const err = wrap(heading - me.angle);
  return { thrust: clamp(thrust, -1, 1), turn: clamp(err * 5, -1, 1), dash, fire: false };
}
