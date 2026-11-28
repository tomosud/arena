// Training bot: MATADOR — holds the center, sidesteps incoming dashes,
// and shoves when the enemy is low on energy or off balance.
const NAME = "トレーナーβ 闘牛士型";
const CATCHPHRASE = "かわして、押す。";

function update(input) {
  const me = input.you, foe = input.enemy;
  const cx = input.arena.cx, cy = input.arena.cy;
  const dxF = foe.x - me.x, dyF = foe.y - me.y;
  const dist = Math.hypot(dxF, dyF);
  const foeSpeed = Math.hypot(foe.vx, foe.vy);

  // default: face the enemy
  let targetAngle = Math.atan2(dyF, dxF);
  let thrust = 0.4, dash = false;

  const myCenterDist = Math.hypot(me.x - cx, me.y - cy);

  if (foeSpeed > 260 && dist < 180) {
    // enemy is dashing at us: sidestep perpendicular, toward center side
    const perp = targetAngle + Math.PI / 2;
    const px = Math.cos(perp), py = Math.sin(perp);
    const toCenter = (cx - me.x) * px + (cy - me.y) * py;
    targetAngle = toCenter >= 0 ? perp : perp + Math.PI;
    thrust = 1;
  } else if (myCenterDist > 120) {
    // regain the center
    targetAngle = Math.atan2(cy - me.y, cx - me.x);
    thrust = 0.9;
  } else if (foe.energy < 35 && dist < 160 && me.energy > 60) {
    // enemy exhausted: shove
    thrust = 1;
    dash = me.dashCooldown <= 0 && dist < 120;
  }

  let diff = targetAngle - me.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  return {
    turn: Math.max(-1, Math.min(1, diff * 3.5)),
    thrust: Math.abs(diff) < 0.6 ? thrust : 0.2,
    dash,
    fire: input.rules.canFire && Math.abs(diff) < 0.2 && dist < 300,
  };
}
