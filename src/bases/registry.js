// src/bases/registry.js
export const baseRegistry = [
  { id: "none", label: "No base", kind: "none" },

  // Example, STL from your CAD, in millimeters, sitting on the ground plane already.
  {
    id: "pedestal_v1",
    label: "Pedestal, round",
    kind: "stl",
    url: "/bases/pedestal_v1.stl",
    units: "mm",
    rotation: [0, 0, 0],
    position: [0, 0, 0],
    scale: 1
  },

  {
    id: "tripod_v1",
    label: "Tripod, slim",
    kind: "stl",
    url: "/bases/tripod_v1.stl",
    units: "mm",
    rotation: [0, 0, 0],
    position: [0, 0, 0],
    scale: 1
  },

  // Built in demo, remove once your STLs are ready
  {
    id: "demo_cylinder",
    label: "Demo cylinder",
    kind: "procedural",
    geom: { type: "cylinder", topDiaMM: 160, bottomDiaMM: 160, heightMM: 40, radialSegments: 96 },
    positionMM: [0, 20, 0]
  }
];
