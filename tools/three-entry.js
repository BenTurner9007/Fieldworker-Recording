// The parts of three.js that OpenTrowel's 3D viewer (js/viewer3d.js) uses, bundled into
// js/vendor/three/three.js. To rebuild after changing this list (from a folder with three and esbuild):
//   npm i three@0.187.0 esbuild
//   npx esbuild tools/three-entry.js --bundle --format=esm --minify --legal-comments=none --outfile=js/vendor/three/three.js \
//     --banner:js="/* three.js r187 (MIT licence, see js/vendor/three/LICENSE): only the parts OpenTrowel's 3D viewer uses, bundled with OrbitControls. https://threejs.org */"
export { Scene, PerspectiveCamera, WebGLRenderer, Group, Mesh, BoxGeometry, BufferGeometry, Float32BufferAttribute, MeshLambertMaterial, MeshBasicMaterial, LineBasicMaterial, LineDashedMaterial, Line, LineSegments, GridHelper, PlaneGeometry, AmbientLight, DirectionalLight, HemisphereLight, Color, DoubleSide, Raycaster, Vector2, Vector3, Box3, Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace, EdgesGeometry, MathUtils } from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
