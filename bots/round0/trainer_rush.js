// Training bot: RUSH — charges straight at the enemy and dashes on contact range.
// This file is also the reference for the bot format (plain script, no modules).
const NAME = "トレーナーα 突進型";
const CATCHPHRASE = "前へ。とにかく前へ。";

function update(input) {
  const me = input.you, foe = input.enemy;
  const dx = foe.x - me.x, dy = foe.y - me.y;
  const dist = Math.hypot(dx, dy);
  const target = Math.atan2(dy, dx);
  let diff = target - me.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const aligned = Math.abs(diff) < 0.25;
  return {
    turn: Math.max(-1, Math.min(1, diff * 3)),
    thrust: aligned ? 1 : 0.3,
    dash: aligned && dist < 140 && me.energy > 60 && me.dashCooldown <= 0,
    fire: aligned && input.rules.canFire && dist < 350,
  };
}
