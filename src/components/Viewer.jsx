// src/components/Viewer.jsx
import React, { Suspense, useEffect } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, GizmoHelper, GizmoViewport, Grid, Html } from "@react-three/drei";
import * as THREE from "three";
import BaseMesh from "../bases/BaseMesh.jsx";
import { mm } from "../utils.js";

export default function Viewer({
  ShapeComponent,
  shapeParams,
  shapeRef,
  baseDef,           // new
  slipRadiusMM = 120,
  limitMM = 240,
  onLimitState = () => {}
}) {
  // check bounding box of the shade only
  useEffect(() => {
    const mesh = shapeRef?.current;
    if (!mesh || !mesh.geometry) return;
    const g = mesh.geometry;
    g.computeBoundingBox();
    const box = g.boundingBox;
    if (!box) return;
    const size = new THREE.Vector3();
    box.getSize(size);
    const xMM = size.x * 1000;
    const yMM = size.y * 1000;
    const zMM = size.z * 1000;
    const exceeds = xMM > limitMM || yMM > limitMM || zMM > limitMM;
    onLimitState(exceeds);
  }, [shapeParams, shapeRef, limitMM, onLimitState]);

  const bg = "#f7fafc";

  return (
    <Canvas shadows camera={{ position: [0.45, 0.35, 0.9], fov: 40 }} dpr={[1, 2]}>
      <color attach="background" args={[bg]} />
      <ambientLight intensity={0.45} />
      <directionalLight position={[2, 4, 2]} intensity={0.9} castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />

      <Suspense fallback={<Html center>Loading...</Html>}>
        {/* base, from registry */}
        {baseDef ? <BaseMesh def={baseDef} /> : null}

        {/* slip guide ring at 240 mm diameter */}
        <SlipGuide radiusM={mm(slipRadiusMM)} />

        {/* shade */}
        {ShapeComponent && shapeParams ? <ShapeComponent forwardedRef={shapeRef} {...shapeParams} /> : null}
      </Suspense>

      <Grid
        args={[2.4, 2.4]}
        cellSize={0.05}
        cellThickness={0.6}
        sectionSize={0.5}
        sectionThickness={1}
        sectionColor="#c7ced6"
        fadeDistance={60}
      />

      <GizmoHelper alignment="bottom-right" margin={[80, 80]}>
        <GizmoViewport axisColors={["#fca5a5", "#86efac", "#93c5fd"]} labelColor="#111827" />
      </GizmoHelper>
      <OrbitControls makeDefault enablePan enableDamping dampingFactor={0.1} />
    </Canvas>
  );
}

function SlipGuide({ radiusM }) {
  const geom = React.useMemo(() => {
    const g = new THREE.RingGeometry(radiusM * 0.98, radiusM, 96);
    g.rotateX(-Math.PI / 2);
    return g;
  }, [radiusM]);
  return (
    <mesh geometry={geom} position={[0, 0.0001, 0]}>
      <meshBasicMaterial color="#94a3b8" transparent opacity={0.35} side={THREE.DoubleSide} />
    </mesh>
  );
}
