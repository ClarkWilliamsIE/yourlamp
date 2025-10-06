// src/shapes/WaistedLobed.jsx
import React, { useMemo } from "react";
import * as THREE from "three";
import { mm, clampNum } from "../utils.js";
import RangeField from "../components/RangeField.jsx";
import { StyleControls, computeStyleDeltaR, defaultStyleKind } from "./surfaceStyles.jsx";

export const id = "waistedLobed";
export const label = "Waisted Lobed";
export const defaults = {
  heightMM: 200,
  topDiaMM: 120,
  bottomDiaMM: 200,
  // segments forced to 512 in code, UI control removed
  segments: 512,
  twistDeg: 20,
  topFlare: 1.0,
  bottomFlare: 0.60,
  waistPos: 0.45,
  waistScale: 0.85,
  waistWidth: 0.18,
  lobeCount: 8,
  lobeAmpMM: 3,
  thicknessMM: 1.2,

  // floor always on, 10 mm thick, 80 mm hole
  floorEnabled: true,
  floorHoleEnabled: true,

  // styles
  styleKind: defaultStyleKind,
  facetCount: 24,
  facetSharp: 0.5
};

function buildGeometry(params, opts = { radialScale: 1, vStepMM: 1.0 }) {
  // hard caps inside the 240 mm envelope
  const heightMM = THREE.MathUtils.clamp(clampNum(params.heightMM, 240), 20, 240);
  const topDiaMM = THREE.MathUtils.clamp(clampNum(params.topDiaMM, 120), 20, 240);
  const bottomDiaMM = THREE.MathUtils.clamp(clampNum(params.bottomDiaMM, 240), 20, 240);
  const segments = 512; // forced
  const twistRad = THREE.MathUtils.degToRad(clampNum(params.twistDeg, 20));
  const tWall = THREE.MathUtils.clamp(clampNum(params.thicknessMM, 1.2), 0.8, 2.0);

  const topFlare = clampNum(params.topFlare, 1);
  const bottomFlare = clampNum(params.bottomFlare, 1);
  const waistPos = THREE.MathUtils.clamp(clampNum(params.waistPos, 0.45), 0, 1);
  const waistScale = clampNum(params.waistScale, 0.85);
  const waistWidth = THREE.MathUtils.clamp(clampNum(params.waistWidth, 0.18), 0.02, 0.4);
  const lobeCount = Math.max(0, Math.floor(clampNum(params.lobeCount, 0)));
  const lobeAmpMM = Math.max(0, clampNum(params.lobeAmpMM, 0));

  // style params
  const styleKind = params.styleKind ?? defaultStyleKind;
  const facetCount = Math.max(3, Math.floor(params.facetCount ?? 24));
  const facetSharp = THREE.MathUtils.clamp(params.facetSharp ?? 0.5, 0, 1);

  // derived and caps
  const h = mm(heightMM);
  const rTopBase = mm(topDiaMM / 2);
  const rBotBase = mm(bottomDiaMM / 2);
  const rMax = mm(240 / 2); // 120 mm radius cap

  // floor, fixed
  const floorEnabled = true;
  const floorThickM = mm(10);
  const holeEnabled = true;
  const holeRadiusM = mm(80 / 2);

  // vertical samples with exact rows at y = 0, y = floorThickM, y = h
  const vStepMM = Math.max(0.1, opts.vStepMM || 1.0);
  const Y = [];
  const pushUnique = y => { if (Y.length === 0 || Math.abs(Y[Y.length - 1] - y) > 1e-9) Y.push(y); };
  pushUnique(0);
  if (floorEnabled && floorThickM > 0 && floorThickM < h) pushUnique(floorThickM);
  const stepM = mm(vStepMM);
  for (let y = stepM; y < h - 1e-9; y += stepM) pushUnique(Math.min(y, h));
  if (Y[Y.length - 1] !== h) pushUnique(h);

  const ny = Y.length - 1;
  const row = segments + 1;

  // profile helpers
  const sigma = Math.max(0.02, waistWidth);
  const flare = t => bottomFlare + (topFlare - bottomFlare) * t;
  const waist = t => 1 + (waistScale - 1) * Math.exp(-0.5 * Math.pow((t - waistPos) / sigma, 2));

  // facet helper
  function applyFacets(theta) {
    if (styleKind !== "facets") return theta;
    const seg = (Math.PI * 2) / facetCount;
    const q = Math.round(theta / seg) * seg;
    return THREE.MathUtils.lerp(theta, q, facetSharp);
  }

  // base radius, lobes, style displacement, then clamp to rMax
  const rLobed = (t, theta) => {
    const rH = (rBotBase + (rTopBase - rBotBase) * t) * flare(t) * waist(t);
    const lobed = rH + mm(lobeAmpMM) * Math.sin(lobeCount * theta);
    const styleDelta = computeStyleDeltaR(params, t, theta, mm);
    return Math.min(rMax, Math.max(0.0001, lobed + styleDelta));
  };

  // build outer positions grid
  const outer = new Array((ny + 1) * row);
  const uvs = [];
  for (let iy = 0; iy <= ny; iy++) {
    const y = Y[iy], t = y / h;
    for (let ix = 0; ix <= segments; ix++) {
      const tx = ix / segments;
      const theta0 = tx * Math.PI * 2;
      const theta = applyFacets(theta0);
      const ang = theta + twistRad * t;
      const rO = rLobed(t, theta0); // keep pattern uniform
      const p = new THREE.Vector3(Math.cos(ang) * rO, y, Math.sin(ang) * rO);
      outer[iy * row + ix] = p;
      uvs.push(tx, t);
    }
  }

  // compute inner positions by offsetting outer along local outward normal
  const pos = [];
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i];
    pos.push(p.x, p.y, p.z);
  }

  const inner = new Array((ny + 1) * row);
  for (let iy = 0; iy <= ny; iy++) {
    for (let ix = 0; ix <= segments; ix++) {
      const idx = iy * row + ix;
      const P = outer[idx];

      const ixL = ix === 0 ? segments - 1 : ix - 1;
      const ixR = ix === segments ? 1 : ix + 1;
      const iLeft = iy * row + ixL;
      const iRight = iy * row + ixR;

      const iyD = Math.max(0, iy - 1);
      const iyU = Math.min(ny, iy + 1);
      const iDown = iyD * row + ix;
      const iUp = iyU * row + ix;

      const dThetaVec = new THREE.Vector3().subVectors(outer[iRight], outer[iLeft]);
      const dTVec = new THREE.Vector3().subVectors(outer[iUp], outer[iDown]);

      const N = new THREE.Vector3().crossVectors(dTVec, dThetaVec).normalize(); // outward
      const innerP = new THREE.Vector3().copy(P).addScaledVector(N, -mm(tWall));

      // keep floor rows exact
      const floorRow = Y.findIndex(v => Math.abs(v - floorThickM) < 1e-9);

      if (iy === 0) innerP.y = 0;
      else if (floorRow >= 0 && iy === floorRow) innerP.y = floorThickM;
      else {
        // clamp height envelope to [0, h] to prevent over 240 mm
        innerP.y = Math.min(h, Math.max(0, innerP.y));
      }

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

  // outer faces
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = outerBase + iy * row + ix;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  // inner faces, reversed, skip band up to floor thickness
  let floorIy = -1;
  if (floorEnabled) {
    for (let i = 0; i < Y.length; i++) if (Math.abs(Y[i] - floorThickM) < 1e-9) floorIy = i;
  }
  const startIy = floorEnabled && floorIy > 0 ? floorIy : 0;
  for (let iy = startIy; iy < ny; iy++) {
    for (let ix = 0; ix < segments; ix++) {
      const A = innerBase + iy * row + ix;
      const B = A + 1;
      const C = A + row;
      const D = C + 1;
      idx.push(A, B, C, B, D, C);
    }
  }

  // bottom and top joins between skins
  for (let ix = 0; ix < segments; ix++) {
    const oA = outerBase + ix;
    const oB = outerBase + ix + 1;
    const iA = innerBase + ix;
    const iB = innerBase + ix + 1;
    idx.push(oA, iA, oB, oB, iA, iB);
  }
  const oTop = outerBase + ny * row;
  const iTop = innerBase + ny * row;
  for (let ix = 0; ix < segments; ix++) {
    const oA = oTop + ix;
    const oB = oTop + ix + 1;
    const iA = iTop + ix;
    const iB = iTop + ix + 1;
    idx.push(oB, iA, oA, oB, iB, iA);
  }

  // floor, annulus with 80 mm hole
  if (floorEnabled && floorIy > 0) {
    const innerRingBottom = [];
    const innerRingTop = [];
    for (let ix = 0; ix <= segments; ix++) {
      innerRingBottom.push(innerBase + 0 * row + ix);
      innerRingTop.push(innerBase + floorIy * row + ix);
    }

    // hole loop verts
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
    // bottom face
    for (let ix = 0; ix < segments; ix++) {
      const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
      const ib0 = innerRingBottom[ix], ib1 = innerRingBottom[ix + 1];
      idx.push(hb1, ib1, ib0); idx.push(hb0, hb1, ib0);
    }
    // top face
    for (let ix = 0; ix < segments; ix++) {
      const ht0 = holeTop[ix], ht1 = holeTop[ix + 1];
      const it0 = innerRingTop[ix], it1 = innerRingTop[ix + 1];
      idx.push(ht0, it0, it1); idx.push(ht0, it1, ht1);
    }
    // vertical wall of the hole
    for (let ix = 0; ix < segments; ix++) {
      const hb0 = holeBottom[ix], hb1 = holeBottom[ix + 1];
      const ht0 = holeTop[ix], ht1 = holeTop[ix + 1];
      idx.push(hb0, hb1, ht0); idx.push(hb1, ht1, ht0);
    }
  }

  // final safety clamp for height envelope on all vertices
  // avoids any numeric creep beyond [0, h]
  for (let i = 1; i < pos.length; i += 3) {
    pos[i] = Math.min(h, Math.max(0, pos[i]));
  }

  const geom = new THREE.BufferGeometry();
  geom.setIndex(idx);
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

export function Controls({ state, setState }) {
  const card = { border: "1px solid #e5e7eb", borderRadius: 14, padding: 12 };
  const grid = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };

  return (
    <div style={card}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Waisted Lobed</div>
      <div style={grid}>
        <RangeField label="Height" value={state.heightMM} onChange={v => setState(s => ({ ...s, heightMM: v }))} min={60} max={240} step={1} unit="mm" />
        <RangeField label="Top diameter" value={state.topDiaMM} onChange={v => setState(s => ({ ...s, topDiaMM: v }))} min={20} max={240} step={1} unit="mm" />
        <RangeField label="Bottom diameter" value={state.bottomDiaMM} onChange={v => setState(s => ({ ...s, bottomDiaMM: v }))} min={20} max={240} step={1} unit="mm" />
        {/* Segments removed, fixed to 512 */}
        <RangeField label="Twist" value={state.twistDeg} onChange={v => setState(s => ({ ...s, twistDeg: v }))} min={-180} max={180} step={1} unit="deg" />
        <RangeField label="Top flare ×" value={state.topFlare} onChange={v => setState(s => ({ ...s, topFlare: v }))} min={0.5} max={1.5} step={0.01} />
        <RangeField label="Bottom flare ×" value={state.bottomFlare} onChange={v => setState(s => ({ ...s, bottomFlare: v }))} min={0.5} max={1.5} step={0.01} />
        <RangeField label="Waist position, 0 to 1" value={state.waistPos} onChange={v => setState(s => ({ ...s, waistPos: v }))} min={0} max={1} step={0.01} />
        <RangeField label="Waist scale ×" value={state.waistScale} onChange={v => setState(s => ({ ...s, waistScale: v }))} min={0.6} max={1.4} step={0.01} />
        <RangeField label="Waist width, 0.02 to 0.4" value={state.waistWidth} onChange={v => setState(s => ({ ...s, waistWidth: v }))} min={0.02} max={0.4} step={0.01} />
        <RangeField label="Lobe count" value={state.lobeCount} onChange={v => setState(s => ({ ...s, lobeCount: v }))} min={0} max={24} step={1} />
        <RangeField label="Lobe amplitude, mm" value={state.lobeAmpMM} onChange={v => setState(s => ({ ...s, lobeAmpMM: v }))} min={0} max={20} step={0.5} unit="mm" />
        <RangeField label="Wall thickness" value={state.thicknessMM} onChange={v => setState(s => ({ ...s, thicknessMM: v }))} min={0.8} max={2.0} step={0.1} unit="mm" />
      </div>

      <StyleControls state={state} setState={setState} />

      <div style={{ marginTop: 10, fontSize: 12, color: "#6b7280" }}>
        Flat floor is on by default [10 mm thick, 80 mm center hole].
      </div>
    </div>
  );
}

// Recompute geometry on any param change so style sliders always live update
export function Shape({ forwardedRef, ...params }) {
  const geom = useMemo(
    () => buildGeometry(params, { radialScale: 1, vStepMM: 1.0 }),
    [params] // depend on the whole params object for live updates
  );
  return (
    <mesh ref={forwardedRef} geometry={geom} castShadow receiveShadow>
      <meshStandardMaterial color="#fff6e5" roughness={0.6} metalness={0} side={THREE.DoubleSide} />
    </mesh>
  );
}

export function buildGeometryForExport(params, opts) { return buildGeometry(params, opts); }
export default { id, label, defaults, Controls, Shape, buildGeometry: buildGeometryForExport };
