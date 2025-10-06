// src/shapes/PetalBloom.jsx
import React, { useMemo } from "react";
import * as THREE from "three";
import { mm, clampNum } from "../utils.js";
import RangeField from "../components/RangeField.jsx";
import { computeStyleDeltaR, StyleControls, defaultStyleKind } from "./surfaceStyles.jsx";

export const id = "petalBloom";
export const label = "Petal Bloom";

export const defaults = {
  // base shape
  heightMM: 220,
  baseDiaMM: 160,
  waistDiaMM: 120,
  topDiaMM: 200,
  waistT: 0.4,
  segments: 128,
  petalCount: 8,
  petalAmpMM: 10,
  petalCurl: 1.2,
  twistDeg: 15,
  thicknessMM: 1.2,

  // kept for compatibility with saved presets, ignored in geometry now
  floorEnabled: true,
  floorHoleEnabled: true,

  // surface style, hosted in surfaceStyles.js
  styleKind: defaultStyleKind,
  vRibCount: 8, vRibAmpMM: 1.4, vRibWidth: 0.30, vRibSoft: 0.25, vRibPhase: 0.0,
  hRibCount: 12, hRibAmpMM: 1.0, hRibWidth: 0.35, hRibSoft: 0.25, hRibPhase: 0.0,
  crossAmpMM: 1.2,
  facetCount: 24,
  facetSharp: 0.55,

  // style thickness behavior
  styleCompensateInner: false  // false means style thickens the wall, true keeps thickness constant
};

function buildGeometry(params, opts = { radialScale: 1, vStepMM: 1.0 }) {
  // clamps
  const heightMM = THREE.MathUtils.clamp(clampNum(params.heightMM, 220), 60, 240);
  const baseDiaMM = THREE.MathUtils.clamp(clampNum(params.baseDiaMM, 160), 40, 240);
  const waistDiaMM = THREE.MathUtils.clamp(clampNum(params.waistDiaMM, 120), 30, 240);
  const topDiaMM = THREE.MathUtils.clamp(clampNum(params.topDiaMM, 200), 40, 240);

  const waistT = THREE.MathUtils.clamp(clampNum(params.waistT, 0.4), 0.1, 0.9);

  const segments = Math.max(16, Math.floor(clampNum(params.segments, 128) * (opts.radialScale || 1)));
  const petalCount = Math.max(0, Math.floor(clampNum(params.petalCount, 8)));
  const petalAmpMM = Math.max(0, clampNum(params.petalAmpMM, 10));
  const petalCurl = THREE.MathUtils.clamp(clampNum(params.petalCurl, 1.2), 0.5, 2.0);
  const twistRad = THREE.MathUtils.degToRad(clampNum(params.twistDeg, 15));

  const tWall = THREE.MathUtils.clamp(clampNum(params.thicknessMM, 1.2), 0.8, 2.0);

  // derived units
  const h = mm(heightMM);
  const rBase = mm(baseDiaMM * 0.5);
  const rWaist = mm(waistDiaMM * 0.5);
  const rTop = mm(topDiaMM * 0.5);

  // floor, always on
  const floorEnabled = true;
  const floorThickM = mm(10);
  const holeEnabled = true;
  const holeRadiusM = mm(80 * 0.5);

  // vertical sampling
  const vStepMM = Math.max(0.5, opts.vStepMM || 1.0);
  const stepM = mm(vStepMM);
  const Y = [];
  const pushUnique = y => { if (Y.length === 0 || Math.abs(Y[Y.length - 1] - y) > 1e-9) Y.push(y); };
  pushUnique(0);
  if (floorEnabled && floorThickM > 0 && floorThickM < h) pushUnique(floorThickM);
  for (let y = stepM; y < h - 1e-9; y += stepM) pushUnique(Math.min(y, h));
  if (Y[Y.length - 1] !== h) pushUnique(h);

  const ny = Y.length - 1;
  const row = segments + 1;

  // base radius profile
  const bottomLockT = 0.03;
  function rProfile(t) {
    if (t <= bottomLockT) return rBase;
    if (t < waistT) {
      const u = (t - bottomLockT) / Math.max(1e-6, (waistT - bottomLockT));
      return THREE.MathUtils.lerp(rBase, rWaist, THREE.MathUtils.clamp(u, 0, 1));
    } else {
      const u = (t - waistT) / Math.max(1e-6, (1 - waistT));
      return THREE.MathUtils.lerp(rWaist, rTop, THREE.MathUtils.clamp(u, 0, 1));
    }
  }

  // base shape only, petals included, style is not applied here
  function rBaseDecorated(t, theta) {
    let r = rProfile(t);
    if (petalCount > 0 && petalAmpMM > 0) {
      const open = Math.pow(t, petalCurl);
      const mod = Math.sin(theta * petalCount) * open;
      r += mm(petalAmpMM) * mod;
    }
    return Math.max(0.0001, r);
  }

  // build outer grid, style wraps over the base
  const outer = new Array((ny + 1) * row);
  const pos = [];
  const uvs = [];

  for (let iy = 0; iy <= ny; iy++) {
    const y = Y[iy];
    const t = y / h;
    for (let ix = 0; ix <= segments; ix++) {
      const tx = ix / segments;

      // theta, with optional faceting when styleKind is facets
      let theta = tx * Math.PI * 2;
      if (params.styleKind === "facets") {
        const facetCount = Math.max(3, Math.floor(params.facetCount ?? 24));
        const facetSharp = THREE.MathUtils.clamp(params.facetSharp ?? 0.55, 0, 1);
        if (facetSharp > 0 && facetCount >= 3) {
          const sector = (theta / (Math.PI * 2)) * facetCount;
          const k = Math.floor(sector) + 0.5;
          const thetaSnap = (k / facetCount) * Math.PI * 2;
          theta = THREE.MathUtils.lerp(theta, thetaSnap, facetSharp);
        }
      }

      const ang = theta + twistRad * t;

      // base radius
      const rBaseM = rBaseDecorated(t, theta);

      // style emboss from surfaceStyles, in meters, wraps outward
      const dStyle = computeStyleDeltaR(params, t, theta, mm);

      const rO = rBaseM + Math.max(0, dStyle); // enforce outward only for a wrap effect
      const p = new THREE.Vector3(Math.cos(ang) * rO, y, Math.sin(ang) * rO);
      p.userData = { dStyle: Math.max(0, dStyle) };
      outer[iy * row + ix] = p;

      pos.push(p.x, p.y, p.z);
      uvs.push(tx, t);
    }
  }

  // inner grid via normal offset
  const inner = new Array((ny + 1) * row);
  const compensateInner = !!params.styleCompensateInner;
  for (let iy = 0; iy <= ny; iy++) {
    for (let ix = 0; ix <= segments; ix++) {
      const idx = iy * row + ix;
      const P = outer[idx];

      const ixL = ix === 0 ? segments - 1 : ix - 1;
      const ixR = ix === segments ? 1 : ix + 1;
      const iyD = Math.max(0, iy - 1);
      const iyU = Math.min(ny, iy + 1);

      const dThetaVec = new THREE.Vector3().subVectors(outer[iy * row + ixR], outer[iy * row + ixL]);
      const dTVec = new THREE.Vector3().subVectors(outer[iyU * row + ix], outer[iyD * row + ix]);
      const N = new THREE.Vector3().crossVectors(dTVec, dThetaVec).normalize(); // outward

      // if compensating, cancel the style thickness on the inner side
      const cancel = compensateInner ? (P.userData?.dStyle || 0) : 0;

      const innerP = new THREE.Vector3().copy(P).addScaledVector(N, -(mm(tWall) + cancel));

      // keep exact y planes for floor rows
      if (floorEnabled) {
        if (iy === 0) innerP.y = 0;
        const fIy = Y.findIndex(v => Math.abs(v - floorThickM) < 1e-9);
        if (fIy >= 0 && iy === fIy) innerP.y = floorThickM;
      }

      inner[idx] = innerP;
    }
  }

  // push inner positions
  for (let i = 0; i < inner.length; i++) {
    const p = inner[i];
    pos.push(p.x, p.y, p.z);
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

  // find floor row
  let floorIy = -1;
  if (floorEnabled) {
    for (let i = 0; i < Y.length; i++) if (Math.abs(Y[i] - floorThickM) < 1e-9) floorIy = i;
  }

  // inner faces, reversed, skip band up to floor thickness
  const startIy = floorEnabled && floorIy > 0 ? floorIy : 0;
  for (let iy = startIy; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const A = innerBase + iy * row + ix;
      const B = A + 1;
      const C = A + row;
      const D = C + 1;
      idxArr.push(A, B, C);
      idxArr.push(B, D, C);
    }
  }

  // join skins at bottom and top
  for (let ix = 0; ix < segments; ix++) {
    const oA = outerBase + ix;
    const oB = outerBase + ix + 1;
    const iA = innerBase + ix;
    const iB = innerBase + ix + 1;
    idxArr.push(oA, iA, oB);
    idxArr.push(oB, iA, iB);
  }
  const oTop = outerBase + ny * row;
  const iTop = innerBase + ny * row;
  for (let ix = 0; ix < segments; ix++) {
    const oA = oTop + ix;
    const oB = oTop + ix + 1;
    const iA = iTop + ix;
    const iB = iTop + ix + 1;
    idxArr.push(oB, iA, oA);
    idxArr.push(oB, iB, iA);
  }

  // floor fill
  if (floorEnabled && floorIy > 0) {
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
      // stitch bottom annulus
      for (let ix = 0; ix < segments; ix++) {
        const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
        const ib0 = innerRingBottom[ix], ib1 = innerRingBottom[ix + 1];
        idxArr.push(hb1, ib1, ib0);
        idxArr.push(hb0, hb1, ib0);
      }
      // stitch top annulus
      for (let ix = 0; ix < segments; ix++) {
        const ht0 = holeTop[ix], ht1 = holeTop[ix + 1];
        const it0 = innerRingTop[ix], it1 = innerRingTop[ix + 1];
        idxArr.push(ht0, it0, it1);
        idxArr.push(ht0, it1, ht1);
      }
      // connect inner wall of the hole
      for (let ix = 0; ix < segments; ix++) {
        const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
        const ht0 = holeTop[ix],   ht1 = holeTop[ix + 1];
        idxArr.push(hb0, hb1, ht0);
        idxArr.push(hb1, ht1, ht0);
      }
    } else {
      // solid disk
      const cBottom = pos.length / 3; pos.push(0, 0, 0); uvs.push(0.5, 0);
      const cTop = pos.length / 3;    pos.push(0, floorThickM, 0); uvs.push(0.5, floorThickM / h);

      for (let ix = 0; ix < segments; ix++) {
        const a = innerRingBottom[ix], b = innerRingBottom[ix + 1];
        idxArr.push(cBottom, b, a);
      }
      for (let ix = 0; ix < segments; ix++) {
        const a = innerRingTop[ix], b = innerRingTop[ix + 1];
        idxArr.push(cTop, a, b);
      }
      // vertical band between planes
      for (let ix = 0; ix < segments; ix++) {
        const a = innerRingBottom[ix], b = innerRingBottom[ix + 1];
        const c = innerRingTop[ix],    d = innerRingTop[ix + 1];
        idxArr.push(a, c, b);
        idxArr.push(b, c, d);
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

export function Controls({ state, setState }) {
  const card = { border: "1px solid #e5e7eb", borderRadius: 14, padding: 12 };
  const grid = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };
  const row = { display: "flex", alignItems: "center", gap: 8, marginTop: 8 };

  return (
    <div style={card}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Petal Bloom</div>
      <div style={grid}>
        <RangeField label="Height" value={state.heightMM} onChange={v => setState(s => ({ ...s, heightMM: v }))} min={60} max={240} step={1} unit="mm" />
        <RangeField label="Base diameter" value={state.baseDiaMM} onChange={v => setState(s => ({ ...s, baseDiaMM: v }))} min={40} max={240} step={1} unit="mm" />
        <RangeField label="Waist diameter" value={state.waistDiaMM} onChange={v => setState(s => ({ ...s, waistDiaMM: v }))} min={30} max={240} step={1} unit="mm" />
        <RangeField label="Top diameter" value={state.topDiaMM} onChange={v => setState(s => ({ ...s, topDiaMM: v }))} min={40} max={240} step={1} unit="mm" />
        <RangeField label="Waist position" value={state.waistT} onChange={v => setState(s => ({ ...s, waistT: v }))} min={0.1} max={0.9} step={0.01} />
        <RangeField label="Segments" value={state.segments} onChange={v => setState(s => ({ ...s, segments: v }))} min={16} max={512} step={1} />
        <RangeField label="Petal count" value={state.petalCount} onChange={v => setState(s => ({ ...s, petalCount: v }))} min={0} max={32} step={1} />
        <RangeField label="Petal amplitude" value={state.petalAmpMM} onChange={v => setState(s => ({ ...s, petalAmpMM: v }))} min={0} max={20} step={0.5} unit="mm" />
        <RangeField label="Petal curl" value={state.petalCurl} onChange={v => setState(s => ({ ...s, petalCurl: v }))} min={0.5} max={2.0} step={0.1} />
        <RangeField label="Twist" value={state.twistDeg} onChange={v => setState(s => ({ ...s, twistDeg: v }))} min={-180} max={180} step={1} unit="deg" />
        <RangeField label="Wall thickness" value={state.thicknessMM} onChange={v => setState(s => ({ ...s, thicknessMM: v }))} min={0.8} max={2.0} step={0.1} unit="mm" />
      </div>

      {/* Style controls from surfaceStyles.js */}
      <div style={{ marginTop: 8 }}>
        <StyleControls state={state} setState={setState} />
      </div>

      {/* Keep inner wall constant thickness toggle */}
      <div style={{ ...row, marginTop: 8 }}>
        <input
          id="styleCompensateInner"
          type="checkbox"
          checked={!!state.styleCompensateInner}
          onChange={e => setState(s => ({ ...s, styleCompensateInner: e.target.checked }))}
        />
        <label htmlFor="styleCompensateInner" style={{ fontSize: 12 }}>
          Keep inner wall constant thickness
        </label>
      </div>

      {/* Floor and centre hole are always enabled, no controls needed */}
    </div>
  );
}

export function Shape({ forwardedRef, ...params }) {
  const deps = [
    // base
    params.heightMM, params.baseDiaMM, params.waistDiaMM, params.topDiaMM, params.waistT,
    params.segments, params.petalCount, params.petalAmpMM, params.petalCurl,
    params.twistDeg, params.thicknessMM,
    // style
    params.styleKind, params.vRibCount, params.vRibAmpMM, params.vRibWidth, params.vRibSoft, params.vRibPhase,
    params.hRibCount, params.hRibAmpMM, params.hRibWidth, params.hRibSoft, params.hRibPhase,
    params.crossAmpMM, params.facetCount, params.facetSharp,
    // thickness behavior
    params.styleCompensateInner
  ];
  const geom = useMemo(() => buildGeometry(params, { radialScale: 1, vStepMM: 1.0 }), deps);
  return (
    <mesh ref={forwardedRef} geometry={geom} castShadow receiveShadow>
      <meshStandardMaterial color="#ffeef2" roughness={0.65} metalness={0} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function buildGeometryForExport(params, opts) { return buildGeometry(params, opts); }
export default { id, label, defaults, Controls, Shape, buildGeometry: buildGeometryForExport };
