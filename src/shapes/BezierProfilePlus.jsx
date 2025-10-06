// src/shapes/BezierProfilePlus.jsx
import React, { useMemo, useCallback, useState } from "react";
import * as THREE from "three";
import { mm, clampNum } from "../utils.js";
import RangeField from "../components/RangeField.jsx";
import { computeStyleDeltaR, StyleControls } from "./surfaceStyles.jsx";

export const id = "bezierProfilePlus";
export const label = "Bezier Profile Plus";

export const defaults = {
  // size
  heightMM: 220,
  baseDiaMM: 160,
  topDiaMM: 160,

  // editable profile nodes
  profileNodes: [
    { y: 0.00, rMM: 80 },
    { y: 0.18, rMM: 70 },
    { y: 0.42, rMM: 90 },
    { y: 0.70, rMM: 75 },
    { y: 1.00, rMM: 80 }
  ],

  // geometry
  thicknessMM: 1.4,

  // curve
  curveTension: 0.15,

  // style parameters
  styleKind: "none",
  vRibCount: 8, vRibAmpMM: 1.4, vRibWidth: 0.30, vRibSoft: 0.25, vRibPhase: 0.0,
  hRibCount: 12, hRibAmpMM: 1.0, hRibWidth: 0.35, hRibSoft: 0.25, hRibPhase: 0.0,
  crossAmpMM: 1.2,
  facetCount: 14, facetSharp: 0.85,

  // floor, hidden in UI, always on
  floorEnabled: true,
  floorHoleEnabled: true
};

/* ---------- helpers ---------- */

const clamp01 = x => Math.max(0, Math.min(1, x));
function lerp(a, b, t) { return a + (b - a) * t; }
function smooth01(x) { const t = clamp01(x); return t * t * (3 - 2 * t); }
function sortNodes(nodes) { return [...nodes].sort((a, b) => a.y - b.y); }

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function evaluateRadiusMM(nodes, t, curveTension) {
  const pts = sortNodes(nodes);
  const n = pts.length;
  if (n === 0) return 0;
  if (t <= pts[0].y) return pts[0].rMM;
  if (t >= pts[n - 1].y) return pts[n - 1].rMM;

  let i = 0;
  for (; i < n - 1; i++) if (t >= pts[i].y && t <= pts[i + 1].y) break;

  const i0 = Math.max(0, i - 1);
  const i1 = i;
  const i2 = i + 1;
  const i3 = Math.min(n - 1, i + 2);

  const y1 = pts[i1].y, y2 = pts[i2].y;
  const u = clamp01((t - y1) / Math.max(1e-6, y2 - y1));

  const rCR = catmullRom(pts[i0].rMM, pts[i1].rMM, pts[i2].rMM, pts[i3].rMM, u);
  const rLin = lerp(pts[i1].rMM, pts[i2].rMM, u);
  return lerp(rCR, rLin, clamp01(curveTension));
}

/* ---------- geometry ---------- */

function buildGeometry(params, opts = { radialScale: 1 }) {
  // fixed sampling and guard
  const V_STEP_MM = 1.0;
  const SEGMENTS = 192 * (opts.radialScale || 1);
  const MAX_OVERHANG_DEG = 45;

  // clamps
  const heightMM  = THREE.MathUtils.clamp(clampNum(params.heightMM, 220), 60, 240);
  const baseDiaMM = THREE.MathUtils.clamp(clampNum(params.baseDiaMM, 160), 40, 240);
  const topDiaMM  = THREE.MathUtils.clamp(clampNum(params.topDiaMM, 160), 30, 240);

  const segments  = Math.max(32, Math.floor(SEGMENTS));
  const vStepMM   = V_STEP_MM;
  const tWallBase = THREE.MathUtils.clamp(clampNum(params.thicknessMM, 1.4), 0.8, 2.0);
  const curveTension = THREE.MathUtils.clamp(clampNum(params.curveTension, 0.15), 0, 1);

  const tanMax = Math.tan(THREE.MathUtils.degToRad(MAX_OVERHANG_DEG));

  // style and facets
  const styleKind  = params.styleKind || "none";
  const facetCount = Math.max(3, Math.floor(clampNum(params.facetCount, 14)));
  const facetSharp = THREE.MathUtils.clamp(clampNum(params.facetSharp, 0.85), 0, 1);

  // derived
  const h = mm(heightMM);
  const baseR = mm(baseDiaMM * 0.5);
  const topR  = mm(topDiaMM  * 0.5);
  const rMax  = mm(240 * 0.5);

  // floor, force enabled
  const floorEnabled = true;
  const floorThickM  = mm(10);
  const holeEnabled  = true;
  const holeRadiusM  = mm(80 * 0.5);

  // nodes with endpoints tied to base and top diameters
  const nodes = sortNodes(params.profileNodes || defaults.profileNodes).map((p, idx, arr) => {
    if (idx === 0) return { y: 0, rMM: baseDiaMM * 0.5 };
    if (idx === arr.length - 1) return { y: 1, rMM: topDiaMM * 0.5 };
    return { y: clamp01(p.y), rMM: Math.max(1, p.rMM) };
  });

  // rows
  const stepM = mm(vStepMM);
  const Y = [];
  const pushUnique = y => { if (Y.length === 0 || Math.abs(Y[Y.length - 1] - y) > 1e-9) Y.push(y); };
  pushUnique(0);
  if (floorThickM > 0 && floorThickM < h) pushUnique(floorThickM);
  for (let y = stepM; y < h - 1e-9; y += stepM) pushUnique(Math.min(y, h));
  if (Y[Y.length - 1] !== h) pushUnique(h);

  const ny = Y.length - 1;
  const row = segments + 1;

  // base profile
  function rAxis(t) {
    const blendSpan = 0.02;
    let r = mm(evaluateRadiusMM(nodes, t, curveTension));
    if (t < blendSpan) r = THREE.MathUtils.lerp(r, baseR, 1 - t / blendSpan);
    if (t > 1 - blendSpan) r = THREE.MathUtils.lerp(r, topR, (t - (1 - blendSpan)) / blendSpan);
    return THREE.MathUtils.clamp(r, 0.0001, rMax);
  }

  // build outer
  const outer = new Array((ny + 1) * row);
  const pos = [];
  const uvs = [];
  const facetAlpha = (styleKind === "facets") ? (2 * Math.PI) / facetCount : 0;

  const prevROuter = new Array(segments + 1).fill(null);
  let prevYForClamp = null;

  for (let iy = 0; iy <= ny; iy++) {
    const y = Y[iy], t = y / h;
    const dy = prevYForClamp == null ? 0 : Math.max(0, y - prevYForClamp);

    for (let ix = 0; ix <= segments; ix++) {
      const tx = ix / segments;
      const theta0 = tx * Math.PI * 2;

      // base radius
      let r = rAxis(t);

      // style delta
      r = Math.min(rMax, Math.max(0.0001, r + computeStyleDeltaR(params, t, theta0, mm)));

      // facets quantize angle
      let theta = theta0;
      if (styleKind === "facets") {
        const cell = Math.floor(theta0 / facetAlpha);
        const center = cell * facetAlpha + facetAlpha * 0.5;
        theta = THREE.MathUtils.lerp(theta0, center, facetSharp);
      }

      // symmetric overhang guard
      if (prevROuter[ix] != null && dy > 0) {
        const rMinAllowed = prevROuter[ix] - tanMax * dy;
        const rMaxAllowed = prevROuter[ix] + tanMax * dy;
        r = THREE.MathUtils.clamp(r, Math.max(0.0001, rMinAllowed), Math.min(rMax, rMaxAllowed));
      }

      prevROuter[ix] = r;

      const p = new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r);
      outer[iy * row + ix] = p;
      pos.push(p.x, p.y, p.z);
      uvs.push(tx, t);
    }

    prevYForClamp = y;
  }

  // inner shell, normal offset with uniform thickness
  const inner = new Array((ny + 1) * row);
  for (let iy = 0; iy <= ny; iy++) {
    const y = Y[iy];
    const wallM = mm(tWallBase);

    for (let ix = 0; ix <= segments; ix++) {
      const idx = iy * row + ix;
      const P = outer[idx];

      const ixL = ix === 0 ? segments - 1 : ix - 1;
      const ixR = ix === segments ? 1 : ix + 1;
      const iLeft  = iy * row + ixL;
      const iRight = iy * row + ixR;

      const iyD = Math.max(0, iy - 1);
      const iyU = Math.min(ny, iy + 1);
      const iDown = iyD * row + ix;
      const iUp   = iyU * row + ix;

      const dThetaVec = new THREE.Vector3().subVectors(outer[iRight], outer[iLeft]);
      const dTVec     = new THREE.Vector3().subVectors(outer[iUp],    outer[iDown]);
      const N = new THREE.Vector3().crossVectors(dTVec, dThetaVec).normalize();
      const innerP = new THREE.Vector3().copy(P).addScaledVector(N, -wallM);

      if (iy === 0) innerP.y = 0;
      const fIy = Y.findIndex(v => Math.abs(v - floorThickM) < 1e-9);
      if (fIy >= 0 && iy === fIy) innerP.y = floorThickM;

      inner[idx] = innerP;
    }
  }

  // push inner positions and uvs
  for (let iy = 0; iy <= ny; iy++) {
    const t = Y[iy] / h;
    for (let ix = 0; ix <= segments; ix++) {
      const p = inner[iy * row + ix];
      pos.push(p.x, p.y, p.z);
      uvs.push(ix / segments, t);
    }
  }

  const outerBase = 0;
  const innerBase = (ny + 1) * row;
  const idxArr = [];

  // outer faces
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = outerBase + iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idxArr.push(a, c, b, b, c, d);
    }
  }

  // floor ring index
  let floorIy = -1;
  for (let i = 0; i < Y.length; i++) if (Math.abs(Y[i] - floorThickM) < 1e-9) floorIy = i;

  // inner faces, reversed, skip floor band
  const startIy = floorIy > 0 ? floorIy : 0;
  for (let iy = startIy; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const A = innerBase + iy * row + ix;
      const B = A + 1;
      const C = A + row;
      const D = C + 1;
      idxArr.push(A, B, C, B, D, C);
    }
  }

  // join skins at bottom and top
  for (let ix = 0; ix < segments; ix++) {
    const oA = outerBase + ix;
    const oB = outerBase + ix + 1;
    const iA = innerBase + ix;
    const iB = innerBase + ix + 1;
    idxArr.push(oA, iA, oB, oB, iA, iB);
  }
  const oTop = outerBase + ny * row;
  const iTop = innerBase + ny * row;
  for (let ix = 0; ix < segments; ix++) {
    const oA = oTop + ix;
    const oB = oTop + ix + 1;
    const iA = iTop + ix;
    const iB = iTop + ix + 1;
    idxArr.push(oB, iA, oA, oB, iB, iA);
  }

  // floor fill, always enabled
  if (floorIy > 0) {
    const innerRingBottom = [];
    const innerRingTop = [];
    for (let ix = 0; ix <= segments; ix++) {
      innerRingBottom.push(innerBase + 0 * row + ix);
      innerRingTop.push(innerBase + floorIy * row + ix);
    }

    if (holeEnabled) {
      const holeBottom = [];
      const holeTop = [];
      for (let ix = 0; ix <= segments; ix++) {
        const theta = (ix / segments) * Math.PI * 2;
        const x = Math.cos(theta) * holeRadiusM;
        const z = Math.sin(theta) * holeRadiusM;

        const iB = pos.length / 3; pos.push(x, 0, z); uvs.push(0.5, 0);
        holeBottom.push(iB);
        const iT = pos.length / 3; pos.push(x, floorThickM, z); uvs.push(0.5, floorThickM / h);
        holeTop.push(iT);
      }
      for (let ix = 0; ix < segments; ix++) {
        const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
        const ib0 = innerRingBottom[ix], ib1 = innerRingBottom[ix + 1];
        idxArr.push(hb1, ib1, ib0); idxArr.push(hb0, hb1, ib0);
      }
      for (let ix = 0; ix < segments; ix++) {
        const ht0 = holeTop[ix], ht1 = holeTop[ix + 1];
        const it0 = innerRingTop[ix], it1 = innerRingTop[ix + 1];
        idxArr.push(ht0, it0, it1); idxArr.push(ht0, it1, ht1);
      }
      for (let ix = 0; ix < segments; ix++) {
        const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
        const ht0 = holeTop[ix],   ht1 = holeTop[ix + 1];
        idxArr.push(hb0, hb1, ht0); idxArr.push(hb1, ht1, ht0);
      }
    } else {
      const cBottom = pos.length / 3; pos.push(0, 0, 0); uvs.push(0.5, 0);
      const cTop    = pos.length / 3; pos.push(0, floorThickM, 0); uvs.push(0.5, floorThickM / h);
      for (let ix = 0; ix < segments; ix++) {
        const a = innerRingBottom[ix], b = innerRingBottom[ix + 1];
        idxArr.push(cBottom, b, a);
      }
      for (let ix = 0; ix < segments; ix++) {
        const a = innerRingTop[ix], b = innerRingTop[ix + 1];
        idxArr.push(cTop, a, b);
      }
      for (let ix = 0; ix < segments; ix++) {
        const a = innerRingBottom[ix], b = innerRingBottom[ix + 1];
        const c = innerRingTop[ix],    d = innerRingTop[ix + 1];
        idxArr.push(a, c, b); idxArr.push(b, c, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setIndex(idxArr);
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

/* ---------- mini SVG editor ---------- */

function ProfileEditor({ nodes, setNodes, baseDiaMM, topDiaMM, onAddNode, onRemoveMid, onRandomize }) {
  const width = 300, height = 300, pad = 12;
  const rMaxMM = 120;
  const xToMM = x => (x - pad) / (width - 2 * pad) * rMaxMM;
  const mmToX = r => pad + (r / rMaxMM) * (width - 2 * pad);
  const yToT = y => 1 - (y - pad) / (height - 2 * pad);
  const tToY = t => pad + (1 - t) * (height - 2 * pad);

  const [drag, setDrag] = useState({ idx: -1 });

  const locked = useMemo(() => {
    const arr = sortNodes(nodes);
    const first = { y: 0, rMM: baseDiaMM * 0.5 };
    const last  = { y: 1, rMM: topDiaMM * 0.5 };
    return [first, ...arr.slice(1, arr.length - 1), last];
  }, [nodes, baseDiaMM, topDiaMM]);

  const onDown = useCallback((e, idx) => { e.preventDefault(); setDrag({ idx }); }, []);
  const onUp = useCallback(() => setDrag({ idx: -1 }), []);

  const onMove = useCallback((e) => {
    if (drag.idx < 0) return;
    const svg = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - svg.left;
    const y = e.clientY - svg.top;
    const r = THREE.MathUtils.clamp(xToMM(x), 0, rMaxMM);
    const t = clamp01(yToT(y));

    setNodes(old => {
      const arr = sortNodes(old);
      if (drag.idx === 0 || drag.idx === arr.length - 1) return arr;
      const prevY = drag.idx > 0 ? arr[drag.idx - 1].y + 0.02 : 0.02;
      const nextY = drag.idx < arr.length - 1 ? arr[drag.idx + 1].y - 0.02 : 0.98;
      const ny = THREE.MathUtils.clamp(t, prevY, nextY);
      arr[drag.idx] = { y: ny, rMM: r };
      return arr;
    });
  }, [drag.idx, setNodes]);

  function evalR(t) { return evaluateRadiusMM(locked, t, 0); }
  const pathD = useMemo(() => {
    const N = 80;
    let d = "";
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const r = evalR(t);
      const x = mmToX(r);
      const y = tToY(t);
      d += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
    }
    return d;
  }, [locked]);

  return (
    <div>
      {/* toolbar next to editor */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
        <button onClick={onAddNode} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d1d5db", background: "white" }}>Add node</button>
        <button onClick={onRemoveMid} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d1d5db", background: "white" }}>Remove a mid node</button>
        <button onClick={onRandomize} title="Randomize all parameters" style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #d1d5db", background: "white" }}>
          Randomize
        </button>
      </div>

      <svg
        width={width}
        height={height}
        style={{ border: "1px solid #e5e7eb", borderRadius: 10, background: "#fafafa", touchAction: "none" }}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
      >
        <g stroke="#e5e7eb" strokeWidth="1">
          {Array.from({ length: 5 }).map((_, i) => {
            const y = pad + (i / 4) * (height - 2 * pad);
            return <line key={`h${i}`} x1={pad} y1={y} x2={width - pad} y2={y} />;
          })}
          {Array.from({ length: 5 }).map((_, i) => {
            const x = pad + (i / 4) * (width - 2 * pad);
            return <line key={`v${i}`} x1={x} y1={pad} x2={x} y2={height - pad} />;
          })}
        </g>
        <text x={pad} y={pad - 3} fontSize="10" fill="#6b7280">top</text>
        <text x={pad} y={height - 2} fontSize="10" fill="#6b7280">base</text>
        <path d={pathD} fill="none" stroke="#6366f1" strokeWidth="2" />
        {locked.map((p, idx) => {
          const x = mmToX(p.rMM);
          const y = tToY(p.y);
          const lockedEnd = idx === 0 || idx === locked.length - 1;
          return (
            <g key={idx} onMouseDown={e => onDown(e, idx)} style={{ cursor: lockedEnd ? "not-allowed" : "grab" }}>
              <circle cx={x} cy={y} r="5" fill={lockedEnd ? "#9ca3af" : "#111827"} />
            </g>
          );
        })}
        {/* simple 240 mm guide in svg space */}
        <line
          x1={pad + (120 / 120) * (width - 2 * pad)} y1={pad}
          x2={pad + (120 / 120) * (width - 2 * pad)} y2={height - pad}
          stroke="#f59e0b" strokeDasharray="4 4" strokeWidth="1"
        />
      </svg>
    </div>
  );
}

/* ---------- randomizer ---------- */

function randBetween(a, b) { return a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(randBetween(a, b + 1)); }
function randChoice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function makeRandomProfileNodes(baseDiaMM, topDiaMM) {
  const count = randInt(3, 6); // internal points, endpoints implied
  const ys = Array.from({ length: count }, () => Math.random()).sort((a, b) => a - b);
  const nodes = [{ y: 0, rMM: baseDiaMM * 0.5 }];

  for (let i = 0; i < ys.length; i++) {
    const y = THREE.MathUtils.clamp(ys[i], 0.05, 0.95);
    // keep within 240 mm envelope, bias near base and top diameters
    const bias = y < 0.5 ? baseDiaMM * 0.5 : topDiaMM * 0.5;
    const r = THREE.MathUtils.clamp(bias + randBetween(-25, 25), 10, 120);
    nodes.push({ y, rMM: r });
  }
  nodes.push({ y: 1, rMM: topDiaMM * 0.5 });
  return sortNodes(nodes);
}

/* ---------- controls and shape ---------- */

export function Controls({ state, setState }) {
  const card = { border: "1px solid #e5e7eb", borderRadius: 14, padding: 12 };
  const grid = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };

  const setNodes = fn => setState(s => {
    const next = fn(s.profileNodes || defaults.profileNodes);
    return { ...s, profileNodes: sortNodes(next) };
  });

  const addNode = () => setNodes(arr => {
    const a = sortNodes(arr);
    let idx = 0, best = 0;
    for (let i = 0; i < a.length - 1; i++) {
      const d = a[i + 1].y - a[i].y;
      if (d > best) { best = d; idx = i; }
    }
    const y = THREE.MathUtils.clamp(a[idx].y + best * 0.5, 0.02, 0.98);
    const rMM = (a[idx].rMM + a[idx + 1].rMM) * 0.5;
    a.splice(idx + 1, 0, { y, rMM });
    return a;
  });

  const removeMidNode = () => setNodes(arr => {
    const a = sortNodes(arr);
    if (a.length <= 3) return a;
    a.splice(Math.floor(a.length / 2), 1);
    return a;
  });

  const randomizeAll = () => {
    setState(s => {
      const styleKinds = ["none", "vRibs", "hRibs", "crossRibs", "facets"];
      const heightMM = Math.round(randBetween(120, 240));
      const baseDiaMM = Math.round(randBetween(60, 200));
      const topDiaMM = Math.round(randBetween(60, 200));
      const thicknessMM = Math.round(randBetween(0.9, 1.8) * 10) / 10;
      const curveTension = Math.round(randBetween(0.0, 1.0) * 100) / 100;

      const styleKind = randChoice(styleKinds);
      const vRibCount = randInt(4, 28);
      const vRibAmpMM = Math.round(randBetween(0.4, 2.2) * 100) / 100;
      const vRibWidth = Math.round(randBetween(0.12, 0.42) * 100) / 100;
      const vRibSoft = Math.round(randBetween(0.05, 0.9) * 100) / 100;
      const vRibPhase = Math.round(randBetween(0, 1) * 100) / 100;

      const hRibCount = randInt(4, 36);
      const hRibAmpMM = Math.round(randBetween(0.4, 2.0) * 100) / 100;
      const hRibWidth = Math.round(randBetween(0.12, 0.42) * 100) / 100;
      const hRibSoft = Math.round(randBetween(0.05, 0.9) * 100) / 100;
      const hRibPhase = Math.round(randBetween(0, 1) * 100) / 100;

      const crossAmpMM = Math.round(randBetween(0.4, 2.4) * 100) / 100;

      const facetCount = randInt(8, 40);
      const facetSharp = Math.round(randBetween(0.4, 0.95) * 100) / 100;

      const nodes = makeRandomProfileNodes(baseDiaMM, topDiaMM);

      return {
        ...s,
        heightMM, baseDiaMM, topDiaMM,
        thicknessMM, curveTension,
        styleKind,
        vRibCount, vRibAmpMM, vRibWidth, vRibSoft, vRibPhase,
        hRibCount, hRibAmpMM, hRibWidth, hRibSoft, hRibPhase,
        crossAmpMM, facetCount, facetSharp,
        profileNodes: nodes,
        floorEnabled: true,
        floorHoleEnabled: true
      };
    });
  };

  return (
    <div style={card}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Bezier Profile Plus</div>

      {/* Editor and toolbar */}
      <ProfileEditor
        nodes={state.profileNodes || defaults.profileNodes}
        setNodes={setNodes}
        baseDiaMM={state.baseDiaMM}
        topDiaMM={state.topDiaMM}
        onAddNode={addNode}
        onRemoveMid={removeMidNode}
        onRandomize={randomizeAll}
      />

      {/* Core sliders */}
      <div style={{ marginTop: 12 }}>
        <div style={grid}>
          <RangeField label="Height" value={state.heightMM} onChange={v => setState(s => ({ ...s, heightMM: v }))} min={60} max={240} step={1} unit="mm" />
          <RangeField label="Base diameter" value={state.baseDiaMM} onChange={v => setState(s => ({ ...s, baseDiaMM: v }))} min={40} max={240} step={1} unit="mm" />
          <RangeField label="Top diameter" value={state.topDiaMM} onChange={v => setState(s => ({ ...s, topDiaMM: v }))} min={30} max={240} step={1} unit="mm" />
          <RangeField label="Wall thickness" value={state.thicknessMM} onChange={v => setState(s => ({ ...s, thicknessMM: v }))} min={0.8} max={2.0} step={0.1} unit="mm" />
          <RangeField label="Curve tension" value={state.curveTension} onChange={v => setState(s => ({ ...s, curveTension: v }))} min={0} max={1} step={0.01} />
        </div>
      </div>

      {/* Style chooser and controls, always visible */}
      <div style={{ marginTop: 12 }}>
        <StyleControls state={state} setState={setState} />
      </div>

      {/* Floor is always on, options removed from UI */}
      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 6 }}>
        Drag the black dots to edit the profile. Endpoints stay tied to base and top diameters. The dashed line marks the 240 mm envelope. Floor and center hole are always enabled.
      </div>
    </div>
  );
}

export function Shape({ forwardedRef, ...params }) {
  // Any change to params, including style sliders, will rebuild the geometry
  const memoKey = JSON.stringify(params);
  const geom = useMemo(() => buildGeometry(params, { radialScale: 1 }), [memoKey]);
  return (
    <mesh ref={forwardedRef} geometry={geom} castShadow receiveShadow>
      <meshStandardMaterial color="#f6f7fb" roughness={0.82} metalness={0.05} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function buildGeometryForExport(params, opts) { return buildGeometry(params, opts); }
export default { id, label, defaults, Controls, Shape, buildGeometry: buildGeometryForExport };
