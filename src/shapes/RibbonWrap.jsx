// src/shapes/RibbonWrap.jsx
import React, { useMemo } from "react";
import * as THREE from "three";
import { mm, clampNum } from "../utils.js";
import RangeField from "../components/RangeField.jsx";
import { computeStyleDeltaR, StyleControls } from "../shapes/surfaceStyles.jsx";

export const id = "ribbonWrap";
export const label = "Ribbon Wrap";

export const defaults = {
  // core size
  heightMM: 220,
  baseDiaMM: 160,      // base footprint, retained at y = 0 band
  waistDiaMM: 150,     // gentle mid pinch
  topDiaMM: 180,       // slight flare near the top

  // ribbon panels
  panelCount: 5,       // number of broad panels
  sweepTurns: 1.0,     // how many times panels drift around from bottom to top
  panelWidth: 0.28,    // 0 to 0.5, fractional width of each panel cell
  panelAmpMM: 12,      // outward displacement at panel centers
  panelSoft: 0.18,     // edge softness, 0 hard, 0.4 very soft
  growPower: 1.4,      // growth of panel effect toward the top

  // mesh quality and structure
  segments: 512,       // angular tessellation, fixed default 512
  thicknessMM: 0.8,    // uniform wall thickness, default 0.8, max 1.5

  // floor, defaults on and hidden
  floorEnabled: true,          // flat floor, 3 mm
  floorHoleEnabled: true,      // 80 mm center hole, hidden

  // surface style
  styleKind: "none"
};

function smooth01(x) { const t = THREE.MathUtils.clamp(x, 0, 1); return t * t * (3 - 2 * t); }
function lerp(a, b, t) { return a + (b - a) * t; }
const frac = x => x - Math.floor(x);

// make a symmetric panel mask in cell space, 1 at center, 0 at edges
function panelMask(uLocal, width, soft) {
  // uLocal in [0, 1], center at 0.5
  const d = Math.abs(uLocal - 0.5);
  const w0 = Math.max(0.01, Math.min(0.49, width));
  const s = Math.max(0.001, soft);
  // falloff starts at w0, then smoothly drops to 0 toward edges
  const t = THREE.MathUtils.clamp((d - w0) / (0.5 - w0 + 1e-6), 0, 1);
  const fall = smooth01(1 - Math.pow(1 - t, 1 + 6 * s));
  return 1 - fall; // 1 at center, 0 at edges
}

function buildGeometry(params, opts = { radialScale: 1, vStepMM: 1.0 }) {
  // size clamps
  const heightMM  = THREE.MathUtils.clamp(clampNum(params.heightMM, 220), 60, 240);
  const baseDiaMM = THREE.MathUtils.clamp(clampNum(params.baseDiaMM, 160), 40, 240);
  const waistDiaMM= THREE.MathUtils.clamp(clampNum(params.waistDiaMM, 150), 30, 240);
  const topDiaMM  = THREE.MathUtils.clamp(clampNum(params.topDiaMM, 180), 40, 240);

  // panels
  const panelCount  = Math.max(3, Math.floor(clampNum(params.panelCount, 5)));
  const sweepTurns  = THREE.MathUtils.clamp(clampNum(params.sweepTurns, 1.0), -3, 3);
  const panelWidth  = THREE.MathUtils.clamp(clampNum(params.panelWidth, 0.28), 0.05, 0.49);
  const panelAmpMM  = Math.max(0, clampNum(params.panelAmpMM, 12));
  const panelSoft   = THREE.MathUtils.clamp(clampNum(params.panelSoft, 0.18), 0, 0.4);
  const growPower   = THREE.MathUtils.clamp(clampNum(params.growPower, 1.4), 0.2, 3.0);

  // mesh quality
  const segments = Math.max(64, Math.floor(clampNum(params.segments, 512) * (opts.radialScale || 1)));

  // structure
  const tWall = THREE.MathUtils.clamp(clampNum(params.thicknessMM, 0.8), 0.8, 1.5);
  const floorEnabled = true; // forced on
  const floorThickM  = mm(3); // 3 mm floor
  const holeEnabled  = true; // forced on
  const holeRadiusM  = mm(80 * 0.5); // 40 mm radius

  // derived
  const h = mm(heightMM);
  const rBase = mm(baseDiaMM * 0.5);
  const rWaist= mm(waistDiaMM * 0.5);
  const rTop  = mm(topDiaMM  * 0.5);

  // keep a flat base band so the stand fit is rock solid
  const bottomLockT = 0.03;

  // vertical samples with exact rows at 0, floor, h
  const vStepMM = Math.max(0.5, opts.vStepMM || 1.0);
  const stepM = mm(vStepMM);
  const Y = [];
  const pushUnique = y => { if (Y.length === 0 || Math.abs(Y[Y.length - 1] - y) > 1e-9) Y.push(y); };
  pushUnique(0);
  if (floorThickM > 0 && floorThickM < h) pushUnique(floorThickM);
  for (let y = stepM; y < h - 1e-9; y += stepM) pushUnique(Math.min(y, h));
  if (Y[Y.length - 1] !== h) pushUnique(h);

  const ny = Y.length - 1;
  const row = segments + 1;

  // base axis radius, soft base to waist to top, with bottom lock
  function rAxis(t) {
    if (t <= bottomLockT) return rBase;
    // simple two stage blend, base to waist, then waist to top
    const waistT = 0.35;
    if (t < waistT) {
      const u = (t - bottomLockT) / Math.max(1e-6, waistT - bottomLockT);
      return lerp(rBase, rWaist, smooth01(u));
    } else {
      const u = (t - waistT) / Math.max(1e-6, 1 - waistT);
      return lerp(rWaist, rTop, smooth01(u));
    }
  }

  // optional facets, snap theta toward bins
  function quantizeTheta(theta, params) {
    if (params.styleKind !== "facets") return theta;
    const count = Math.max(3, Math.floor(params.facetCount || 12));
    const sharp = THREE.MathUtils.clamp(params.facetSharp ?? 0.5, 0, 1);
    const bin = Math.round((theta / (Math.PI * 2)) * count);
    const snapped = (bin / count) * (Math.PI * 2);
    return THREE.MathUtils.lerp(theta, snapped, sharp);
  }

  // ribbon modulation with style delta
  function rDecorated(t, theta) {
    const thetaQ = quantizeTheta(theta, params);
    const r = rAxis(t);

    // panel sweep
    const phase = sweepTurns * t;                           // how far the panels slid
    const uPanels = frac(panelCount * (thetaQ / (Math.PI * 2)) + phase);
    const mask = panelMask(uPanels, panelWidth, panelSoft); // 0..1
    const growth = Math.pow(t, growPower);                  // more effect near the top
    const panelOut = mm(panelAmpMM) * mask * growth;

    // surface style radial delta
    const styleDelta = computeStyleDeltaR(params, t, thetaQ, mm) || 0;

    const out = r + panelOut + styleDelta;
    return Math.max(0.0001, Math.min(out, mm(240 * 0.5)));  // respect 240 mm envelope
  }

  // build outer grid
  const outer = new Array((ny + 1) * row);
  const pos = [];
  const uvs = [];

  for (let iy = 0; iy <= ny; iy++) {
    const yOrig = Y[iy];
    const t = yOrig / h;

    for (let ix = 0; ix <= segments; ix++) {
      const tx = ix / segments;
      const theta = tx * Math.PI * 2;

      const rO = rDecorated(t, theta);

      // world position, base rows unchanged
      const y = (iy === 0 || Math.abs(yOrig - floorThickM) < 1e-9)
        ? yOrig
        : yOrig;

      const p = new THREE.Vector3(Math.cos(theta) * rO, y, Math.sin(theta) * rO);
      outer[iy * row + ix] = p;
      pos.push(p.x, p.y, p.z);
      uvs.push(tx, t);
    }
  }

  // inner grid via normal offset, keeps uniform wall thickness
  const inner = new Array((ny + 1) * row);

  for (let iy = 0; iy <= ny; iy++) {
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

      const dThetaVec = new THREE.Vector3().subVectors(outer[iRight], outer[iLeft]); // angular
      const dTVec     = new THREE.Vector3().subVectors(outer[iUp],    outer[iDown]); // vertical
      const N = new THREE.Vector3().crossVectors(dTVec, dThetaVec).normalize();      // outward

      const innerP = new THREE.Vector3().copy(P).addScaledVector(N, -mm(tWall));

      // lock floor planes so the floor stays flat
      if (iy === 0) innerP.y = 0;
      const fIy = Y.findIndex(v => Math.abs(v - floorThickM) < 1e-9);
      if (fIy >= 0 && iy === fIy) innerP.y = floorThickM;

      inner[idx] = innerP;
    }
  }

  // push inner after outer
  for (let i = 0; i < inner.length; i++) {
    const p = inner[i];
    pos.push(p.x, p.y, p.z);
  }

  const outerBase = 0;
  const innerBase = (ny + 1) * row;
  const idx = [];

  // outer surface
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = outerBase + iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  // floor ring index, if any
  let floorIy = -1;
  for (let i = 0; i < Y.length; i++) if (Math.abs(Y[i] - floorThickM) < 1e-9) floorIy = i;

  // inner surface, reverse winding, skip up to floor
  const startIy = floorIy > 0 ? floorIy : 0;
  for (let iy = startIy; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const A = innerBase + iy * row + ix;
      const B = A + 1;
      const C = A + row;
      const D = C + 1;
      idx.push(A, B, C);
      idx.push(B, D, C);
    }
  }

  // join skins at very bottom and top
  for (let ix = 0; ix < segments; ix++) {
    const oA = outerBase + ix;
    const oB = outerBase + ix + 1;
    const iA = innerBase + ix;
    const iB = innerBase + ix + 1;
    idx.push(oA, iA, oB);
    idx.push(oB, iA, iB);
  }
  const oTop = outerBase + ny * row;
  const iTop = innerBase + ny * row;
  for (let ix = 0; ix < segments; ix++) {
    const oA = oTop + ix;
    const oB = oTop + ix + 1;
    const iA = iTop + ix;
    const iB = iTop + ix + 1;
    idx.push(oB, iA, oA);
    idx.push(oB, iB, iA);
  }

  // floor, hole annulus
  if (floorIy > 0 && holeEnabled) {
    const innerRingBottom = [];
    const innerRingTop = [];
    for (let ix = 0; ix <= segments; ix++) {
      innerRingBottom.push(innerBase + 0 * row + ix);
      innerRingTop.push(innerBase + floorIy * row + ix);
    }

    const holeBottom = [];
    const holeTop = [];
    const localUvs = [];
    for (let ix = 0; ix <= segments; ix++) {
      const theta = (ix / segments) * Math.PI * 2;
      const x = Math.cos(theta) * holeRadiusM;
      const z = Math.sin(theta) * holeRadiusM;
      const iB = pos.length / 3; pos.push(x, 0, z); localUvs.push(0.5, 0);
      holeBottom.push(iB);
      const iT = pos.length / 3; pos.push(x, floorThickM, z); localUvs.push(0.5, floorThickM / h);
      holeTop.push(iT);
    }
    // bottom annulus
    for (let ix = 0; ix < segments; ix++) {
      const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
      const ib0 = innerRingBottom[ix], ib1 = innerRingBottom[ix + 1];
      idx.push(hb1, ib1, ib0);
      idx.push(hb0, hb1, ib0);
    }
    // top annulus
    for (let ix = 0; ix < segments; ix++) {
      const ht0 = holeTop[ix], ht1 = holeTop[ix + 1];
      const it0 = innerRingTop[ix], it1 = innerRingTop[ix + 1];
      idx.push(ht0, it0, it1);
      idx.push(ht0, it1, ht1);
    }
    // inner wall of the hole
    for (let ix = 0; ix < segments; ix++) {
      const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
      const ht0 = holeTop[ix],   ht1 = holeTop[ix + 1];
      idx.push(hb0, hb1, ht0);
      idx.push(hb1, ht1, ht0);
    }
  } else if (floorIy > 0) {
    // solid disk fallback, should not happen with holeEnabled true
    const innerRingBottom = [];
    const innerRingTop = [];
    for (let ix = 0; ix <= segments; ix++) {
      innerRingBottom.push(innerBase + 0 * row + ix);
      innerRingTop.push(innerBase + floorIy * row + ix);
    }
    const cBottom = pos.length / 3; pos.push(0, 0, 0);
    const cTop    = pos.length / 3; pos.push(0, floorThickM, 0);
    for (let ix = 0; ix < segments; ix++) {
      const a = innerRingBottom[ix], b = innerRingBottom[ix + 1];
      idx.push(cBottom, b, a);
    }
    for (let ix = 0; ix < segments; ix++) {
      const a = innerRingTop[ix], b = innerRingTop[ix + 1];
      idx.push(cTop, a, b);
    }
    for (let ix = 0; ix < segments; ix++) {
      const a = innerRingBottom[ix], b = innerRingBottom[ix + 1];
      const c = innerRingTop[ix],    d = innerRingTop[ix + 1];
      idx.push(a, c, b);
      idx.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setIndex(idx);
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));

  // cylindrical uvs for both shells
  const uvsAttr = [];
  for (let iy = 0; iy <= ny; iy++) {
    const t = Y[iy] / h;
    for (let ix = 0; ix <= segments; ix++) {
      const tx = ix / segments;
      uvsAttr.push(tx, t);
    }
  }
  for (let iy = 0; iy <= ny; iy++) {
    const t = Y[iy] / h;
    for (let ix = 0; ix <= segments; ix++) {
      const tx = ix / segments;
      uvsAttr.push(tx, t);
    }
  }
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvsAttr, 2));
  geom.computeVertexNormals();
  return geom;
}

export function Controls({ state, setState }) {
  const card = { border: "1px solid #e5e7eb", borderRadius: 14, padding: 12 };
  const grid = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };

  return (
    <div style={card}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Ribbon Wrap</div>
      <div style={grid}>
        <RangeField label="Height" value={state.heightMM} onChange={v => setState(s => ({ ...s, heightMM: v }))} min={60} max={240} step={1} unit="mm" />
        <RangeField label="Base diameter" value={state.baseDiaMM} onChange={v => setState(s => ({ ...s, baseDiaMM: v }))} min={40} max={240} step={1} unit="mm" />
        <RangeField label="Waist diameter" value={state.waistDiaMM} onChange={v => setState(s => ({ ...s, waistDiaMM: v }))} min={30} max={240} step={1} unit="mm" />
        <RangeField label="Top diameter" value={state.topDiaMM} onChange={v => setState(s => ({ ...s, topDiaMM: v }))} min={40} max={240} step={1} unit="mm" />

        <RangeField label="Panel count" value={state.panelCount} onChange={v => setState(s => ({ ...s, panelCount: v }))} min={3} max={12} step={1} />
        <RangeField label="Sweep turns" value={state.sweepTurns} onChange={v => setState(s => ({ ...s, sweepTurns: v }))} min={-3} max={3} step={0.1} />
        <RangeField label="Panel width" value={state.panelWidth} onChange={v => setState(s => ({ ...s, panelWidth: v }))} min={0.05} max={0.49} step={0.01} />
        <RangeField label="Panel amplitude" value={state.panelAmpMM} onChange={v => setState(s => ({ ...s, panelAmpMM: v }))} min={0} max={25} step={0.5} unit="mm" />
        <RangeField label="Panel softness" value={state.panelSoft} onChange={v => setState(s => ({ ...s, panelSoft: v }))} min={0} max={0.4} step={0.01} />
        <RangeField label="Growth power" value={state.growPower} onChange={v => setState(s => ({ ...s, growPower: v }))} min={0.2} max={3.0} step={0.05} />

        {/* Segments control hidden by request, default is 512 */}
        {/* <RangeField label="Segments" ... /> */}
        <RangeField label="Wall thickness" value={state.thicknessMM} onChange={v => setState(s => ({ ...s, thicknessMM: v }))} min={0.8} max={1.5} step={0.1} unit="mm" />
      </div>

      {/* Floor and hole controls hidden, both enabled by default */}

      {/* Surface style controls */}
      <StyleControls state={state} setState={setState} />
    </div>
  );
}

export function Shape({ forwardedRef, ...params }) {
  const deps = [
    params.heightMM, params.baseDiaMM, params.waistDiaMM, params.topDiaMM,
    params.panelCount, params.sweepTurns, params.panelWidth, params.panelAmpMM,
    params.panelSoft, params.growPower,
    params.segments, params.thicknessMM,
    // style deps, add broad set so geometry updates when changed
    params.styleKind, params.vRibCount, params.vRibAmpMM, params.vRibWidth, params.vRibSoft, params.vRibPhase,
    params.hRibCount, params.hRibAmpMM, params.hRibWidth, params.hRibSoft, params.hRibPhase,
    params.crossAmpMM,
    params.helixBands, params.helixTurns, params.helixAmpMM, params.helixWidth, params.helixSoft, params.helixPhase,
    params.rippleAmpMM, params.rippleFreq, params.rippleDecay, params.ripplePhase, params.rippleCenterU, params.rippleCenterT, params.rippleAniso,
    params.diamondAmpMM, params.diamondCountU, params.diamondCountT, params.diamondWidth, params.diamondSoft, params.diamondSkew, params.diamondPhase, params.diamondRound,
    params.noiseAmpMM, params.noiseScaleTheta, params.noiseScaleT, params.noiseDetail, params.noiseRoughness, params.noiseSeed,
    params.facetCount, params.facetSharp
  ];
  const geom = useMemo(() => buildGeometry(params, { radialScale: 1, vStepMM: 1.0 }), deps);
  return (
    <mesh ref={forwardedRef} geometry={geom} castShadow receiveShadow>
      <meshStandardMaterial color="#f7f7fb" roughness={0.8} metalness={0.05} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function buildGeometryForExport(params, opts) { return buildGeometry(params, opts); }
export default { id, label, defaults, Controls, Shape, buildGeometry: buildGeometryForExport };
