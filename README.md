# Part Studio

Browser-based parametric CAD for 3D printing. Runs entirely in the browser; nothing is uploaded.

Open it at https://harsh3261.github.io/part-studio/ — or download `PartStudio-offline.html` and open it in Chrome or Edge on a computer to use it with no internet.

- Sketch constraints and driving dimensions linked to variables; configurations (variants) per part
- Edge fillet and chamfer (straight edges); assembly mates (face to face, concentric)
- Feature tree with history: extrude, revolve, box, cylinder, sphere, tube, hole (ISO clearance / counterbore / countersink), printable threads (ISO metric, UNC), shell, round edges, plane cut, linear / circular pattern, mirror, scale, imported meshes
- Sketcher: lines, rectangles, circles, per-corner fillets, typed dimensions, grid and point snapping, image tracing
- Global variables and expressions in every field; mm or inch
- Assemblies with placement, explode and interference check
- Drawings: third-angle views, section A–A, shaded isometric, overall dimensions, centre marks and hole callouts, GD&T frames and datums, title block, BOM table; PDF, PNG or SVG
- BOM with quantities, material, estimated mass, filament and cost; CSV export
- Import STEP / IGES (OpenCascade), STL, DXF; export STL and 3MF
- Print check against a chosen printer's build volume, overhang map, section view, measure

Geometry kernel: [Manifold](https://github.com/elalish/manifold) (Apache-2.0). STEP/IGES reader: [occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1, OpenCascade). Viewer: three.js (MIT).
