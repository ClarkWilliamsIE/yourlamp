// src/shapes/surfaceStyles.js
import * as THREE from "three";
import React from "react";
import RangeField from "../components/RangeField.jsx";

// local helpers
const clamp01 = x => Math.max(0, Math.min(1, x));
function smooth01(x) { const t = clamp01(x); return t * t * (3 - 2 * t); }
const fract = x => x - Math.floor(x);
const lerp = (a, b, t) => a + (b - a) * t;

// simple value noise with smooth interpolation, deterministic with seed
function hash(n) { return fract(Math.sin(n) * 43758.5453123); }
function noise2D(x, y, seed = 0) {
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const a = hash(i * 157.0 + j * 113.0 + seed * 19.0);
  const b = hash((i + 1) * 157.0 + j * 113.0 + seed * 19.0);
  const c = hash(i * 157.0 + (j + 1) * 113.0 + seed * 19.0);
  const d = hash((i + 1) * 157.0 + (j + 1) * 113.0 + seed * 19.0);
  const ux = smooth01(fx), uy = smooth01(fy);
  const ab = lerp(a, b, ux);
  const cd = lerp(c, d, ux);
  return lerp(ab, cd, uy); // 0..1
}
function fbm2D(x, y, octaves = 3, roughness = 0.5, seed = 0) {
  let amp = 1.0;
  let freq = 1.0;
  let sum = 0.0;
  let norm = 0.0;
  for (let k = 0; k < Math.max(1, Math.floor(octaves)); k++) {
    sum += amp * noise2D(x * freq, y * freq, seed + k * 101.0);
    norm += amp;
    amp *= clamp01(roughness);
    freq *= 2.0;
  }
  return norm > 0 ? sum / norm : 0.0; // 0..1
}

// symmetric band mask, 1 at cell center, 0 at edges
function bandMask(uLocal, width, soft) {
  const d = Math.abs((uLocal % 1 + 1) % 1 - 0.5);
  const w0 = THREE.MathUtils.clamp(width, 0.02, 0.49);
  const s = THREE.MathUtils.clamp(soft, 0, 1);
  const t = THREE.MathUtils.clamp((d - w0) / (0.5 - w0 + 1e-6), 0, 1);
  const fall = smooth01(Math.pow(t, 1 - s));
  return 1 - fall;
}

export const STYLE_KINDS = [
  { value: "none", label: "None" },
  { value: "vRibs", label: "Vertical ribs" },
  { value: "hRibs", label: "Horizontal ribs" },
  { value: "crossRibs", label: "Cross ribs" },
  { value: "facets", label: "Faceted panels" },
  // extras
  { value: "helicalRib", label: "Helical rib" },
  { value: "waterRipples", label: "Water ripples" },
  { value: "diamondQuilt", label: "Diamond quilt" },
  { value: "noiseBumps", label: "Organic noise" }
];

export const defaultStyleKind = "none";

// Computes radial displacement in meters from style
// mmFn is a function that converts millimeters to meters
export function computeStyleDeltaR(params, t, theta, mmFn) {
  const {
    styleKind = "none",

    // existing styles
    vRibCount = 48, vRibAmpMM = 1.4, vRibWidth = 0.30, vRibSoft = 0.25, vRibPhase = 0.0,
    hRibCount = 12, hRibAmpMM = 1.0, hRibWidth = 0.35, hRibSoft = 0.25, hRibPhase = 0.0,
    crossAmpMM = 1.2,

    // helical rib
    helixBands = 1,
    helixTurns = 2,
    helixAmpMM = 1.2,
    helixWidth = 0.25,
    helixSoft = 0.2,
    helixPhase = 0.0,

    // water ripples, single source
    rippleAmpMM = 1.2,
    rippleFreq = 12.0,
    rippleDecay = 4.0,
    ripplePhase = 0.0,
    rippleCenterU = 0.0,
    rippleCenterT = 0.5,
    rippleAniso = 1.0,

    // diamond quilt
    diamondAmpMM = 1.2,
    diamondCountU = 16,
    diamondCountT = 16,
    diamondWidth = 0.18,
    diamondSoft = 0.25,
    diamondSkew = 1.0,
    diamondPhase = 0.0,
    diamondRound = 0.5,

    // simple noise bumps
    noiseAmpMM = 0.8,
    noiseScaleTheta = 12.0,
    noiseScaleT = 12.0,
    noiseDetail = 3,
    noiseRoughness = 0.5,
    noiseSeed = 0
  } = params;

  // simple fade near the base
  const fadeBaseSpan = 0.05;
  const baseFade = t >= fadeBaseSpan ? 1 : smooth01(t / fadeBaseSpan);

  // helpful coords
  const uTheta = theta / (Math.PI * 2); // 0..1 around
  const vHeight = t; // 0..1 up

  // precompute masks for legacy styles
  let vMask, hMask;
  if (styleKind === "vRibs" || styleKind === "crossRibs") {
    const u = uTheta * Math.max(1, vRibCount) + vRibPhase;
    vMask = bandMask(u, THREE.MathUtils.clamp(vRibWidth, 0.02, 0.49), THREE.MathUtils.clamp(vRibSoft, 0, 1));
  }
  if (styleKind === "hRibs" || styleKind === "crossRibs") {
    const v = vHeight * Math.max(1, hRibCount) + hRibPhase;
    hMask = bandMask(v, THREE.MathUtils.clamp(hRibWidth, 0.02, 0.49), THREE.MathUtils.clamp(hRibSoft, 0, 1));
  }

  // legacy styles
  if (styleKind === "vRibs") return mmFn(Math.max(0, vRibAmpMM)) * vMask * baseFade;
  if (styleKind === "hRibs") return mmFn(Math.max(0, hRibAmpMM)) * hMask * baseFade;
  if (styleKind === "crossRibs") return mmFn(Math.max(0, crossAmpMM)) * vMask * hMask * baseFade;

  // helical rib
  if (styleKind === "helicalRib") {
    const s = helixBands * uTheta + helixTurns * vHeight + helixPhase; // helical coordinate
    const mask = bandMask(s, THREE.MathUtils.clamp(helixWidth, 0.02, 0.49), THREE.MathUtils.clamp(helixSoft, 0, 1));
    return mmFn(Math.max(0, helixAmpMM)) * mask * baseFade;
  }

  // water ripples, concentric rings on unwrapped surface, decaying with radius
  if (styleKind === "waterRipples") {
    const du = Math.abs(((uTheta - rippleCenterU + 0.5) % 1 + 1) % 1 - 0.5);
    const dv = vHeight - rippleCenterT;
    const aniso = THREE.MathUtils.clamp(rippleAniso, 0.2, 5.0);
    const r = Math.hypot(du * aniso, dv);
    const wave = Math.sin(2.0 * Math.PI * (rippleFreq * r + ripplePhase));
    const decay = Math.exp(-THREE.MathUtils.clamp(rippleDecay, 0, 20) * r);
    return mmFn(Math.max(0, rippleAmpMM)) * wave * decay * baseFade;
  }

  // diamond quilt using crossed diagonal bands
  if (styleKind === "diamondQuilt") {
    const pu = uTheta * Math.max(1, diamondCountU) + diamondPhase;
    const pv = vHeight * Math.max(1, diamondCountT);
    const k = THREE.MathUtils.clamp(diamondSkew, 0.25, 4.0);
    const w = THREE.MathUtils.clamp(diamondWidth, 0.01, 0.49);
    const s = THREE.MathUtils.clamp(diamondSoft, 0, 1);
    const mPlus = bandMask(pu + pv * k, w, s);
    const mMinus = bandMask(pu - pv * k, w, s);
    const round = THREE.MathUtils.lerp(1.0, 0.25, clamp01(diamondRound));
    const mask = Math.pow(mPlus * mMinus, round);
    return mmFn(Math.max(0, diamondAmpMM)) * mask * baseFade;
  }

  // simple value noise bumps
  if (styleKind === "noiseBumps") {
    const nx = uTheta * Math.max(1e-3, noiseScaleTheta);
    const ny = vHeight * Math.max(1e-3, noiseScaleT);
    const n = fbm2D(nx, ny, noiseDetail, noiseRoughness, noiseSeed); // 0..1
    const signed = (n - 0.5) * 2.0; // -1..1
    return mmFn(noiseAmpMM) * signed * baseFade;
  }

  // facets are handled in the main file by angle quantization
  return 0;
}

// Style specific controls
export function StyleControls({ state, setState }) {
  const grid = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
        <label htmlFor="styleKind" style={{ fontSize: 12, color: "#374151" }}>Style</label>
        <select
          id="styleKind"
          value={STYLE_KINDS.some(k => k.value === state.styleKind) ? state.styleKind : defaultStyleKind}
          onChange={e => setState(s => ({ ...s, styleKind: e.target.value }))}
          style={{ border: "1px solid #d1d5db", borderRadius: 8, padding: "6px 8px", background: "white" }}
        >
          {STYLE_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
      </div>

      {state.styleKind === "vRibs" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Rib count" value={state.vRibCount} onChange={v => setState(s => ({ ...s, vRibCount: v }))} min={1} max={64} step={1} />
          <RangeField label="Rib amplitude, mm" value={state.vRibAmpMM} onChange={v => setState(s => ({ ...s, vRibAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
          <RangeField label="Rib width" value={state.vRibWidth} onChange={v => setState(s => ({ ...s, vRibWidth: v }))} min={0.02} max={0.49} step={0.01} />
          <RangeField label="Rib softness" value={state.vRibSoft} onChange={v => setState(s => ({ ...s, vRibSoft: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Rib phase" value={state.vRibPhase} onChange={v => setState(s => ({ ...s, vRibPhase: v }))} min={0} max={1} step={0.01} />
        </div>
      )}

      {state.styleKind === "hRibs" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Ring count" value={state.hRibCount} onChange={v => setState(s => ({ ...s, hRibCount: v }))} min={1} max={64} step={1} />
          <RangeField label="Ring amplitude, mm" value={state.hRibAmpMM} onChange={v => setState(s => ({ ...s, hRibAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
          <RangeField label="Ring width" value={state.hRibWidth} onChange={v => setState(s => ({ ...s, hRibWidth: v }))} min={0.02} max={0.49} step={0.01} />
          <RangeField label="Ring softness" value={state.hRibSoft} onChange={v => setState(s => ({ ...s, hRibSoft: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Ring phase" value={state.hRibPhase} onChange={v => setState(s => ({ ...s, hRibPhase: v }))} min={0} max={1} step={0.01} />
        </div>
      )}

      {state.styleKind === "crossRibs" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Vertical rib count" value={state.vRibCount} onChange={v => setState(s => ({ ...s, vRibCount: v }))} min={1} max={64} step={1} />
          <RangeField label="Vertical width" value={state.vRibWidth} onChange={v => setState(s => ({ ...s, vRibWidth: v }))} min={0.02} max={0.49} step={0.01} />
          <RangeField label="Vertical softness" value={state.vRibSoft} onChange={v => setState(s => ({ ...s, vRibSoft: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Horizontal ring count" value={state.hRibCount} onChange={v => setState(s => ({ ...s, hRibCount: v }))} min={1} max={64} step={1} />
          <RangeField label="Horizontal width" value={state.hRibWidth} onChange={v => setState(s => ({ ...s, hRibWidth: v }))} min={0.02} max={0.49} step={0.01} />
          <RangeField label="Horizontal softness" value={state.hRibSoft} onChange={v => setState(s => ({ ...s, hRibSoft: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Cross amplitude, mm" value={state.crossAmpMM} onChange={v => setState(s => ({ ...s, crossAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
        </div>
      )}

      {state.styleKind === "facets" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Facet count" value={state.facetCount} onChange={v => setState(s => ({ ...s, facetCount: v }))} min={3} max={96} step={1} />
          <RangeField label="Facet sharpness" value={state.facetSharp} onChange={v => setState(s => ({ ...s, facetSharp: v }))} min={0} max={1} step={0.01} />
        </div>
      )}

      {state.styleKind === "helicalRib" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Helix bands" value={state.helixBands} onChange={v => setState(s => ({ ...s, helixBands: v }))} min={1} max={12} step={1} />
          <RangeField label="Helix turns" value={state.helixTurns} onChange={v => setState(s => ({ ...s, helixTurns: v }))} min={0} max={24} step={0.25} />
          <RangeField label="Helix amplitude, mm" value={state.helixAmpMM} onChange={v => setState(s => ({ ...s, helixAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
          <RangeField label="Helix width" value={state.helixWidth} onChange={v => setState(s => ({ ...s, helixWidth: v }))} min={0.02} max={0.49} step={0.01} />
          <RangeField label="Helix softness" value={state.helixSoft} onChange={v => setState(s => ({ ...s, helixSoft: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Helix phase" value={state.helixPhase} onChange={v => setState(s => ({ ...s, helixPhase: v }))} min={0} max={1} step={0.01} />
        </div>
      )}

      {state.styleKind === "waterRipples" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Ripple amplitude, mm" value={state.rippleAmpMM} onChange={v => setState(s => ({ ...s, rippleAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
          <RangeField label="Ripple frequency" value={state.rippleFreq} onChange={v => setState(s => ({ ...s, rippleFreq: v }))} min={1} max={64} step={0.5} />
          <RangeField label="Decay" value={state.rippleDecay} onChange={v => setState(s => ({ ...s, rippleDecay: v }))} min={0} max={10} step={0.1} />
          <RangeField label="Phase" value={state.ripplePhase} onChange={v => setState(s => ({ ...s, ripplePhase: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Center U" value={state.rippleCenterU} onChange={v => setState(s => ({ ...s, rippleCenterU: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Center T" value={state.rippleCenterT} onChange={v => setState(s => ({ ...s, rippleCenterT: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Anisotropy" value={state.rippleAniso} onChange={v => setState(s => ({ ...s, rippleAniso: v }))} min={0.2} max={5} step={0.05} />
        </div>
      )}

      {state.styleKind === "diamondQuilt" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Diamond count U" value={state.diamondCountU} onChange={v => setState(s => ({ ...s, diamondCountU: v }))} min={2} max={128} step={1} />
          <RangeField label="Diamond count T" value={state.diamondCountT} onChange={v => setState(s => ({ ...s, diamondCountT: v }))} min={2} max={128} step={1} />
          <RangeField label="Amplitude, mm" value={state.diamondAmpMM} onChange={v => setState(s => ({ ...s, diamondAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
          <RangeField label="Band width" value={state.diamondWidth} onChange={v => setState(s => ({ ...s, diamondWidth: v }))} min={0.01} max={0.49} step={0.01} />
          <RangeField label="Band softness" value={state.diamondSoft} onChange={v => setState(s => ({ ...s, diamondSoft: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Skew" value={state.diamondSkew} onChange={v => setState(s => ({ ...s, diamondSkew: v }))} min={0.25} max={4} step={0.01} />
          <RangeField label="Roundness" value={state.diamondRound} onChange={v => setState(s => ({ ...s, diamondRound: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Phase" value={state.diamondPhase} onChange={v => setState(s => ({ ...s, diamondPhase: v }))} min={0} max={1} step={0.01} />
        </div>
      )}

      {state.styleKind === "noiseBumps" && (
        <div style={{ marginTop: 8, ...grid }}>
          <RangeField label="Noise amplitude, mm" value={state.noiseAmpMM} onChange={v => setState(s => ({ ...s, noiseAmpMM: v }))} min={0} max={3} step={0.05} unit="mm" />
          <RangeField label="Theta scale" value={state.noiseScaleTheta} onChange={v => setState(s => ({ ...s, noiseScaleTheta: v }))} min={1} max={128} step={1} />
          <RangeField label="Height scale" value={state.noiseScaleT} onChange={v => setState(s => ({ ...s, noiseScaleT: v }))} min={1} max={128} step={1} />
          <RangeField label="Detail, octaves" value={state.noiseDetail} onChange={v => setState(s => ({ ...s, noiseDetail: v }))} min={1} max={6} step={1} />
          <RangeField label="Roughness" value={state.noiseRoughness} onChange={v => setState(s => ({ ...s, noiseRoughness: v }))} min={0} max={1} step={0.01} />
          <RangeField label="Seed" value={state.noiseSeed} onChange={v => setState(s => ({ ...s, noiseSeed: v }))} min={0} max={1000} step={1} />
        </div>
      )}
    </>
  );
}
