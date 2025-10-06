// src/bases/BaseMesh.jsx
import React, { useMemo } from "react";
import * as THREE from "three";
import { useLoader } from "@react-three/fiber";
import { STLLoader } from "three-stdlib";
import { mm } from "../utils.js";

export default function BaseMesh({ def }) {
  if (!def || def.kind === "none") return null;

  // common material
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ color: "#9aa3ac", roughness: 0.8, metalness: 0 }),
    []
  );

  if (def.kind === "stl") {
    const geom = useLoader(STLLoader, def.url);
    // If your exports are in millimeters, scale to meters
    const scale = def.units === "mm" ? 0.001 : 1;

    return (
      <mesh
        geometry={geom}
        material={material}
        castShadow
        receiveShadow
        scale={[scale * (def.scale || 1), scale * (def.scale || 1), scale * (def.scale || 1)]}
        rotation={(def.rotation || [0, 0, 0]).map(Number)}
        position={(def.position || [0, 0, 0]).map(Number)}
      />
    );
  }

  // simple built in shapes for placeholders or demos
  if (def.kind === "procedural") {
    const geom = useMemo(() => {
      const g = def.geom || {};
      if (g.type === "cylinder") {
        const rt = mm((g.topDiaMM || 120) / 2);
        const rb = mm((g.bottomDiaMM || 120) / 2);
        const h = mm(g.heightMM || 100);
        return new THREE.CylinderGeometry(rt, rb, h, g.radialSegments || 64);
      }
      return new THREE.BoxGeometry(mm(100), mm(20), mm(100));
    }, [def]);

    const pos = def.positionMM ? [mm(def.positionMM[0]), mm(def.positionMM[1]), mm(def.positionMM[2])] : (def.position || [0, 0, 0]);
    const rot = (def.rotation || [0, 0, 0]).map(Number);
    const scl = def.scale || 1;

    return <mesh geometry={geom} material={material} castShadow receiveShadow position={pos} rotation={rot} scale={[scl, scl, scl]} />;
  }

  return null;
}
