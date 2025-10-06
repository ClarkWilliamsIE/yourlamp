// src/App.jsx
import React, { useMemo, useRef, useState } from "react";
import Viewer from "./components/Viewer.jsx";
import ExportShadeSTLButton from "./components/ExportShadeSTLButton.jsx";
import SHAPES from "./shapes/registry.js";
import { baseRegistry } from "./bases/registry.js";

export default function App() {
  // shopper selections
  const [selectedId, setSelectedId] = useState("");
  const [perShapeState, setPerShapeState] = useState({});
  const [baseId, setBaseId] = useState(baseRegistry[0]?.id || "none");

  // export and limit controls
  const [overLimit, setOverLimit] = useState(false);
  const EXPORT_QUALITY = "high";

  const shapeRef = useRef();

  const shapeDef = useMemo(
    () => SHAPES.find(s => s.id === selectedId) || null,
    [selectedId]
  );

  const baseDef = useMemo(
    () => baseRegistry.find(b => b.id === baseId) || baseRegistry[0],
    [baseId]
  );

  const shapeState = perShapeState[selectedId] || shapeDef?.defaults || null;
  const setShapeState = updater => {
    if (!shapeDef) return;
    setPerShapeState(prev => {
      const current = prev[selectedId] ?? shapeDef.defaults;
      const next = typeof updater === "function" ? updater(current) : updater;
      return { ...prev, [selectedId]: next };
    });
  };

  // size rules
  const BOTTOM_DIAMETER_MM = 240;
  const SLIP_RADIUS_MM = BOTTOM_DIAMETER_MM / 2;

  // pass bottomDiaMM into the shape so the slip is fixed
  const shapeParams = shapeState ? { ...shapeState, bottomDiaMM: BOTTOM_DIAMETER_MM } : null;

  // styles
  const shell = { display: "grid", gridTemplateColumns: "380px 1fr", height: "100vh", width: "100vw", background: "#f6f7fb" };
  const left  = { padding: 16, borderRight: "1px solid #e5e7eb", background: "#fff", overflowY: "auto" };
  const right = { minWidth: 0 };
  const input = { width: "100%", border: "1px solid #e5e7eb", borderRadius: 10, padding: "6px 8px" };
  const banner = {
    background: overLimit ? "#fee2e2" : "#ecfdf5",
    color: overLimit ? "#991b1b" : "#065f46",
    border: `1px solid ${overLimit ? "#fecaca" : "#a7f3d0"}`,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    fontSize: 13
  };

  // helper, try to capture a small PNG from the Viewer if it exposes capture
  async function capturePreviewDataUrl() {
    try {
      // support both sync and async capture patterns
      if (shapeRef.current?.capturePNG) {
        const maybePromise = shapeRef.current.capturePNG({ width: 480, height: 480, quality: 0.85 });
        const dataUrl = typeof maybePromise?.then === "function" ? await maybePromise : maybePromise;
        if (typeof dataUrl === "string" && dataUrl.startsWith("data:image")) return dataUrl;
      }
    } catch {}
    return null;
  }

  // build compact cart item
  async function buildCartItem() {
    const name =
      (shapeDef?.label || "Custom Lamp") +
      (baseDef?.label ? ` with ${baseDef.label}` : "");
    const previewDataUrl = await capturePreviewDataUrl();
    return {
      id: (crypto?.randomUUID && crypto.randomUUID()) || String(Date.now()),
      name,
      quantity: 1,
      params: {
        shapeId: selectedId,
        baseId,
        ...shapeParams,
      },
      thumbnailDataUrl: previewDataUrl
    };
  }

  // send to parent page, with fallback to local cart if not in iframe
  async function sendToParent(next = "cart") {
    const item = await buildCartItem();
    const payload = { type: "YL_ADD_TO_CART", item, next: next === "checkout" ? "checkout" : "cart" };

    // in iframe, talk to parent
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*"); // during dev, allow any. tighten later.
      return;
    }

    // fallback, not in iframe, save locally so testing still works
    try {
      const raw = localStorage.getItem("cart");
      const arr = Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
      arr.push({ designName: item.name, quantity: item.quantity, params: item.params, preview: item.thumbnailDataUrl });
      localStorage.setItem("cart", JSON.stringify(arr));
      window.location.href = "/pages/cart.html" + (next === "checkout" ? "?checkout=1" : "");
    } catch {
      alert("Could not save to cart. Please try again.");
    }
  }

  return (
    <div style={shell}>
      <div style={left}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 8px" }}>Lamp Shade Generator</h1>

        {/* limit status */}
        <div style={banner}>
          {overLimit
            ? "Model exceeds 240 mm in at least one dimension. Reduce size before export."
            : "Within 240 mm in all directions. Good to print."}
        </div>

        {/* base picker */}
        <div style={{ border: "1px solid #e5e7eb", borderRadius: 14, padding: 12, marginBottom: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Choose base</div>
          <select value={baseId} onChange={e => setBaseId(e.target.value)} style={input}>
            {baseRegistry.map(b => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
          <div style={{ fontSize: 12, color: "#6b7280", marginTop: 6 }}>
            Preview only, base is not included in the STL export.
          </div>
        </div>

        {/* shade style picker */}
        <div style={{ border: "1px solid #e5e7eb", borderRadius: 14, padding: 12, marginBottom: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Shade style</div>
          <select
            value={selectedId}
            onChange={e => {
              const id = e.target.value;
              setSelectedId(id);
              if (id && !perShapeState[id]) {
                const def = SHAPES.find(s => s.id === id)?.defaults ?? {};
                setPerShapeState(ps => ({ ...ps, [id]: def }));
              }
            }}
            style={input}
          >
            <option value="">Pick a style</option>
            {SHAPES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <div style={{ fontSize: 12, color: "#6b7280", marginTop: 6 }}>
            Bottom diameter is fixed at {BOTTOM_DIAMETER_MM} mm for all styles.
          </div>
        </div>

        {/* style specific controls */}
        {shapeDef && shapeState && <shapeDef.Controls state={shapeState} setState={setShapeState} />}

        {/* export and checkout */}
        {shapeDef && shapeParams ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <ExportShadeSTLButton
              shapeDef={shapeDef}
              shapeParams={shapeParams}
              exportQuality={EXPORT_QUALITY}
              disabled={overLimit}
            />
            <button
              className="btn btn-primary"
              disabled={overLimit}
              onClick={() => sendToParent("checkout")}
              title={overLimit ? "Reduce size before checkout" : "Save and go to checkout"}
            >
              Save and checkout
            </button>
            <button
              className="btn btn-ghost"
              disabled={overLimit}
              onClick={() => sendToParent("cart")}
              title={overLimit ? "Reduce size before adding to cart" : "Save to cart"}
            >
              Save to cart
            </button>
          </div>
        ) : null}
      </div>

      {/* 3D viewer */}
      <div style={right}>
        <Viewer
          ShapeComponent={shapeDef ? shapeDef.Shape : null}
          shapeParams={shapeParams}
          shapeRef={shapeRef}
          baseDef={baseDef}
          slipRadiusMM={SLIP_RADIUS_MM}
          limitMM={BOTTOM_DIAMETER_MM}
          onLimitState={setOverLimit}
        />
      </div>
    </div>
  );
}
