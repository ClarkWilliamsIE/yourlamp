// src/components/RangeField.jsx
import React from "react";

export default function RangeField({
  label,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  unit = ""
}) {
  return (
    <label style={{ fontSize: 12 }}>
      <div style={{ marginBottom: 4 }}>{label}</div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number(value)}
        onChange={e => onChange(Number(e.target.value))}
        style={{ width: "100%" }}
      />
      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
        {Number(value).toFixed(step < 1 ? 2 : 0)} {unit}
      </div>
    </label>
  );
}
