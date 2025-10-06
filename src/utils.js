// src/utils.js
export function mm(v) { return v / 1000; }         // mm to meters
export function clampNum(v, def) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}
