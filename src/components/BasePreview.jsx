// src/components/BasePreview.jsx
import React, { useEffect, useState } from "react";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";

export default function BasePreview({ file, scale = 0.001, color = "#888888" }) {
  const [geom, setGeom] = useState(null);

  useEffect(() => {
    if (!file) { setGeom(null); return; }
    const url = URL.createObjectURL(file);
    const loader = new STLLoader();
    loader.load(
      url,
      geometry => {
        geometry.computeVertexNormals();
        setGeom(geometry);
        URL.revokeObjectURL(url);
      },
      undefined,
      err => {
        console.error("STL load error", err);
        URL.revokeObjectURL(url);
      }
    );
  }, [file]);

  if (!geom) return null;

  return (
    <group scale={[scale, scale, scale]} rotation={[-Math.PI / 2, 0, 0]}>
      {/* STL is often Z up, rotate into Y up */}
      <mesh geometry={geom} castShadow receiveShadow>
        <meshStandardMaterial color={color} roughness={0.6} metalness={0.1} />
      </mesh>
    </group>
  );
}
