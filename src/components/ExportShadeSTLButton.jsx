// src/components/ExportShadeSTLButton.jsx
import React, { useState } from "react";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";

const QUALITY_PRESETS = {
  normal: { radialScale: 1, vStepMM: 1.0 },
  high:   { radialScale: 2, vStepMM: 0.5 },
  ultra:  { radialScale: 3, vStepMM: 0.25 },
};

function buildSTLBlob(shapeDef, shapeParams, exportQuality) {
  if (!shapeDef?.buildGeometry) throw new Error("This style does not support export yet");
  const opts = QUALITY_PRESETS[exportQuality] || QUALITY_PRESETS.high;
  const geom = shapeDef.buildGeometry(shapeParams, opts);
  const mesh = new THREE.Mesh(geom);
  const exporter = new STLExporter();
  const arrayBuffer = exporter.parse(mesh, { binary: true });
  return new Blob([arrayBuffer], { type: "application/octet-stream" });
}

export default function ExportShadeSTLButton({ shapeDef, shapeParams, exportQuality = "high", disabled }) {
  const onClick = () => {
    try {
      const blob = buildSTLBlob(shapeDef, shapeParams, exportQuality);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${shapeDef?.id || "lampshade"}.stl`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      alert(err.message || "Export failed");
    }
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{ padding: "8px 12px", borderRadius: 12, border: "1px solid #111", background: "#111", color: "#fff", opacity: disabled ? 0.6 : 1 }}
      title={disabled ? "Model is over the 240 mm limit" : "Download STL"}
    >
      Export STL
    </button>
  );
}

export function SaveAndCheckoutButton({
  shapeDef,
  shapeParams,
  exportQuality = "high",
  disabled,
  serverBaseUrl = "/api",
  orderOptions = {},
}) {
  const [busy, setBusy] = useState(false);

  const onClick = async () => {
    if (disabled || busy) return;
    try {
      setBusy(true);
      const stlBlob = buildSTLBlob(shapeDef, shapeParams, exportQuality);

      const fd = new FormData();
      fd.append("file", stlBlob, `${shapeDef?.id || "lampshade"}.stl`);
      fd.append("params", JSON.stringify(shapeParams || {}));
      fd.append("options", JSON.stringify(orderOptions || {}));

      const designRes = await fetch(`${serverBaseUrl}/designs`, { method: "POST", body: fd });
      if (!designRes.ok) throw new Error("Failed to save design");
      const { designId } = await designRes.json();

      const checkoutRes = await fetch(`${serverBaseUrl}/create-checkout-session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ designId, ...orderOptions }),
      });
      if (!checkoutRes.ok) throw new Error("Failed to create checkout session");
      const { url } = await checkoutRes.json();

      window.location.href = url;
    } catch (err) {
      console.error(err);
      alert(err.message || "Could not start checkout");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      style={{ padding: "8px 12px", borderRadius: 12, border: "1px solid #0a0", background: "#0a0", color: "#fff", opacity: disabled || busy ? 0.6 : 1 }}
      title={disabled ? "Model is over the 240 mm limit" : "Save design and go to payment"}
    >
      {busy ? "Saving..." : "Save and checkout"}
    </button>
  );
}
