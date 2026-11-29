// Bot sandbox — loads a single-file bot (plain script, no modules) into a
// node:vm context with no I/O access, and calls update(input) per tick with a
// hard time budget. A bot that throws or times out loses that tick (no action);
// too many strikes disables it for the rest of the match.

import vm from 'node:vm';
import fs from 'node:fs';

export const MAX_BYTES = 8192;
export const LOAD_TIMEOUT_MS = 1000;
export const TICK_TIMEOUT_MS = 10;
export const MAX_STRIKES = 60;

export function loadBot(path, id) {
  const src = fs.readFileSync(path, 'utf8');
  const bytes = Buffer.byteLength(src, 'utf8');
  if (bytes > MAX_BYTES) {
    throw new Error(`bot too large: ${bytes} bytes (max ${MAX_BYTES})`);
  }
  if (/\brequire\s*\(|\bimport\s|process\.|globalThis|Function\s*\(|eval\s*\(/.test(src)) {
    throw new Error('forbidden token found (require/import/process/globalThis/Function/eval)');
  }
  const logs = [];
  const ctx = vm.createContext(Object.create(null), { name: `bot:${id}` });
  ctx.Math = Math;
  ctx.console = { log: (...a) => { if (logs.length < 200) logs.push(a.map(String).join(' ')); } };
  new vm.Script(src, { filename: path }).runInContext(ctx, { timeout: LOAD_TIMEOUT_MS });
  // const/let bindings are lexical (not context properties) — probe from inside.
  const probe = new vm.Script(
    '({ hasUpdate: typeof update === "function",' +
    '   name: typeof NAME === "string" ? NAME : null,' +
    '   catchphrase: typeof CATCHPHRASE === "string" ? CATCHPHRASE : null,' +
    '   spec: (typeof SPEC === "object" && SPEC) ? JSON.parse(JSON.stringify(SPEC)) : null })'
  ).runInContext(ctx, { timeout: LOAD_TIMEOUT_MS });
  if (!probe.hasUpdate) {
    throw new Error('bot must define function update(input)');
  }
  const callScript = new vm.Script('__out = update(__input);', { filename: `${path}#tick` });
  let strikes = 0, disabled = false, lastError = null;

  return {
    id,
    path,
    bytes,
    name: probe.name ? String(probe.name).slice(0, 40) : id,
    catchphrase: probe.catchphrase ? String(probe.catchphrase).slice(0, 80) : '',
    spec: probe.spec,
    logs,
    get strikes() { return strikes; },
    get disabled() { return disabled; },
    get lastError() { return lastError; },
    update(input) {
      if (disabled) return null;
      try {
        ctx.__input = input;
        ctx.__out = null;
        callScript.runInContext(ctx, { timeout: TICK_TIMEOUT_MS });
        return ctx.__out;
      } catch (e) {
        strikes++;
        lastError = String(e && e.message || e);
        if (strikes >= MAX_STRIKES) disabled = true;
        return null;
      }
    },
  };
}
