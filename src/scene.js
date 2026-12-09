import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const C = {
  sky: 0x79899c, lawn: 0x667768, concrete: 0xaaa99b, plaster: 0xd6c6a8,
  cream: 0xe6d7be, white: 0xe4e1d8, roof: 0x925b4b, trim: 0xb98765,
  wood: 0x684a38, darkWood: 0x362c29, glass: 0x507889, green: 0x476c4d,
  blue: 0x387bb1, cyan: 0x5dd6e6, teal: 0x21c49a, amber: 0xf1b54d,
  red: 0xee6a65, ink: 0x152a32, floor: 0xcdbb9c, tile: 0xd6d2c6,
};

const matCache = new Map();
const geoCache = new Map();
const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);
function mat(color, roughness = 0.78, metalness = 0.02, extra = '') {
  const key = `${color}-${roughness}-${metalness}-${extra}`;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  return matCache.get(key);
}
function createSurfaceTexture(base, accents, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = base; ctx.fillRect(0, 0, canvas.width, canvas.height);
  let seed = 193;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 2600; i++) {
    ctx.globalAlpha = 0.08 + random() * 0.16;
    ctx.fillStyle = accents[Math.floor(random() * accents.length)];
    const size = 1 + random() * 2.5;
    ctx.fillRect(random() * 256, random() * 256, size, size);
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  return texture;
}
function createSkyDome() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms: { sunDirection: { value: new THREE.Vector3(-0.4, 0.72, 0.56).normalize() } },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 sunDirection;
      varying vec3 vDirection;
      void main() {
        vec3 direction = normalize(vDirection);
        float elevation = clamp(direction.y, -0.12, 1.0);
        float horizon = smoothstep(-0.12, 0.52, elevation);
        vec3 sky = mix(vec3(0.2, 0.36, 0.48), vec3(0.035, 0.09, 0.18), horizon);
        sky = mix(sky, vec3(0.12, 0.3, 0.43), smoothstep(0.1, 0.46, elevation) * 0.42);
        float sunDot = max(dot(direction, normalize(sunDirection)), 0.0);
        float halo = pow(sunDot, 10.0) * 0.28 + pow(sunDot, 130.0) * 1.5;
        sky += vec3(1.0, 0.72, 0.44) * halo;
        float cloudWave = sin(direction.x * 17.0 + sin(direction.z * 11.0)) *
          cos(direction.z * 14.0 - direction.x * 5.0);
        float cloudBand = smoothstep(0.12, 0.5, cloudWave) *
          smoothstep(-0.02, 0.18, elevation) * (1.0 - smoothstep(0.27, 0.5, elevation));
        sky = mix(sky, vec3(0.88, 0.81, 0.7), cloudBand * 0.16);
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(110, 40, 24), material);
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  return dome;
}
function createGlowTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.12, 'rgba(255,255,255,.82)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,.22)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
function box(w, h, d, color, pos, parent, options = {}) {
  const key = `${w},${h},${d}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.BoxGeometry(w, h, d));
  const mesh = new THREE.Mesh(geoCache.get(key), options.material || mat(color, options.roughness ?? 0.78, options.metalness ?? 0.02));
  mesh.position.set(...pos);
  if (options.rotation) mesh.rotation.set(...options.rotation);
  mesh.castShadow = options.castShadow ?? true; mesh.receiveShadow = options.receiveShadow ?? true;
  if (options.name) mesh.name = options.name;
  parent.add(mesh);
  return mesh;
}
function cyl(radiusTop, radiusBottom, height, color, pos, parent, radial = 12, options = {}) {
  const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radial);
  const mesh = new THREE.Mesh(geometry, options.material || mat(color, options.roughness ?? 0.78, options.metalness ?? 0.02));
  mesh.position.set(...pos);
  if (options.rotation) mesh.rotation.set(...options.rotation);
  mesh.castShadow = options.castShadow ?? true; mesh.receiveShadow = options.receiveShadow ?? true;
  parent.add(mesh); return mesh;
}
function sphere(radius, color, pos, parent, options = {}) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), options.material || mat(color, options.roughness ?? 0.8, options.metalness ?? 0));
  mesh.position.set(...pos); mesh.castShadow = options.castShadow ?? true; mesh.receiveShadow = options.receiveShadow ?? true; parent.add(mesh); return mesh;
}
function barBetween(a, b, radius, color, parent, metalness = 0.1) {
  const start = v3(a), end = v3(b), delta = new THREE.Vector3().subVectors(end, start);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, delta.length(), 6), mat(color, 0.54, metalness));
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function roundedRectShape(width, height, radius) {
  const left=-width/2,right=width/2,bottom=-height/2,top=height/2,r=Math.min(radius,width/2,height/2);
  const shape=new THREE.Shape();
  shape.moveTo(left+r,bottom); shape.lineTo(right-r,bottom); shape.quadraticCurveTo(right,bottom,right,bottom+r);
  shape.lineTo(right,top-r); shape.quadraticCurveTo(right,top,right-r,top);
  shape.lineTo(left+r,top); shape.quadraticCurveTo(left,top,left,top-r);
  shape.lineTo(left,bottom+r); shape.quadraticCurveTo(left,bottom,left+r,bottom);
  return shape;
}
function createCushion(parent,width,height,depth,position,material,{flat=false,rotation=0,seamColor=0xd0d0c6}={}) {
  const shape=roundedRectShape(width,height,Math.min(width,height)*0.18);
  const geometry=new THREE.ExtrudeGeometry(shape,{
    depth:depth*0.58,steps:1,bevelEnabled:true,bevelSegments:4,
    bevelThickness:depth*0.21,bevelSize:depth*0.1,curveSegments:8,
  });
  geometry.center();
  const group=new THREE.Group(); group.position.set(...position); parent.add(group);
  if(flat){group.rotation.y=rotation;group.rotateX(-Math.PI/2);}else group.rotation.z=rotation;
  const pillow=new THREE.Mesh(geometry,material); pillow.castShadow=true; pillow.receiveShadow=true; group.add(pillow);
  const seamShape=roundedRectShape(width-0.075,height-0.075,Math.min(width,height)*0.18-0.035);
  const seamPoints=seamShape.getPoints(8).map(point=>new THREE.Vector3(point.x,point.y,depth*0.48));
  const seam=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(seamPoints),new THREE.LineBasicMaterial({color:seamColor,transparent:true,opacity:0.72}));
  group.add(seam);
  return group;
}
function createQuilt(parent,width,startZ,endZ,topY,material) {
  const columns=44,rows=40,positions=[],indices=[];
  const smooth=value=>{const t=THREE.MathUtils.clamp(value,0,1);return t*t*(3-2*t);};
  const surface=(u,v)=>{
    const x=(u-0.5)*width,z=startZ+v*(endZ-startZ);
    const foot=smooth((z-0.88)/0.58),side=smooth((Math.abs(x)-1.48)/0.36);
    const edge=Math.max(foot,side);
    const folds=(Math.sin(x*6.8+z*3.1)*0.018+Math.sin(x*12.7-z*5.4)*0.008)*(1-edge*0.55);
    const y=topY-foot*0.25-side*0.18+folds;
    return new THREE.Vector3(x,y,z);
  };
  for(let row=0;row<=rows;row++){
    const v=row/rows;
    for(let column=0;column<=columns;column++){
      const point=surface(column/columns,v);positions.push(point.x,point.y,point.z);
      if(row<rows&&column<columns){
        const a=row*(columns+1)+column,b=a+columns+1;
        indices.push(a,b,a+1,b,b+1,a+1);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  const group=new THREE.Group();parent.add(group);
  const quilt=new THREE.Mesh(geometry,material);quilt.castShadow=true;quilt.receiveShadow=true;group.add(quilt);
  const stitchMaterial=new THREE.MeshStandardMaterial({color:0xc2cbca,roughness:1});
  const addStitch=(points)=>{
    const curve=new THREE.CatmullRomCurve3(points);
    const stitch=new THREE.Mesh(new THREE.TubeGeometry(curve,64,0.006,4,false),stitchMaterial);
    stitch.castShadow=false;group.add(stitch);
  };
  for(const u of [0.25,0.5,0.75]){
    const points=[];
    for(let i=0;i<=24;i++){const point=surface(u,i/24);point.y+=0.008;points.push(point);}
    addStitch(points);
  }
  for(const v of [0.28,0.56,0.82]){
    const points=[];
    for(let i=0;i<=30;i++){const point=surface(i/30,v);point.y+=0.008;points.push(point);}
    addStitch(points);
  }
  return group;
}
function labelSprite(text, scale = 1, color = '#fff8ea') {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 120;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(20,32,38,.86)'; ctx.beginPath(); ctx.roundRect(5, 5, 502, 110, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(235,217,185,.58)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = color; ctx.font = '700 31px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 256, 61, 470);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(2.8 * scale, 0.66 * scale, 1); return sprite;
}
function makeOled() {
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  const ctx = canvas.getContext('2d'); const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const paint = (data) => {
    const d = data || {};
    const value = (key) => Number.isFinite(d[key]) ? d[key] : 0;
    const state = d.alertState || 'normal';
    const status = state === 'alert' ? 'ALERT' : state === 'warning' ? 'WARNING' : state === 'watch' ? 'WATCH' : 'NORMAL';
    ctx.fillStyle = '#031b1d'; ctx.fillRect(0, 0, 640, 360);
    ctx.strokeStyle = '#56e0bc'; ctx.lineWidth = 5; ctx.strokeRect(9, 9, 622, 342);
    ctx.fillStyle = '#80d9c1'; ctx.font = 'bold 28px monospace'; ctx.fillText('AGNITRA  /  VIRTUAL', 28, 48);
    ctx.strokeStyle = '#245b51'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(28, 62); ctx.lineTo(612, 62); ctx.stroke();
    ctx.fillStyle = '#80d9c1'; ctx.font = 'bold 18px monospace';
    ctx.fillText('CURRENT', 28, 94); ctx.fillText('JOINT ACTUAL', 330, 94);
    ctx.fillStyle = '#b7ffe9'; ctx.font = 'bold 34px monospace';
    ctx.fillText(`${value('current').toFixed(1)} A`, 28, 133);
    ctx.fillText(`${value('temperature').toFixed(1)} C`, 330, 133);
    ctx.fillStyle = '#80d9c1'; ctx.font = 'bold 18px monospace';
    ctx.fillText('EXPECTED', 28, 190); ctx.fillText('AMBIENT', 330, 190);
    ctx.fillStyle = '#8ff4d7'; ctx.font = 'bold 29px monospace';
    ctx.fillText(`${value('expected').toFixed(1)} C`, 28, 226);
    ctx.fillText(`${value('ambient').toFixed(1)} C`, 330, 226);
    ctx.font = 'bold 27px monospace'; ctx.fillStyle = '#c9ffe9';
    ctx.fillText(`Z ${value('zScore').toFixed(1)}`, 28, 278);
    ctx.fillStyle = state === 'alert' ? '#ff7b71' : state === 'warning' ? '#ffd06b' : '#94ffe1';
    ctx.fillText(status, 330, 278);
    ctx.font = '16px monospace'; ctx.fillStyle = '#84cbb7';
    ctx.fillText('SIMULATED VALUES  ·  NO SENSOR INPUT', 28, 324);
    texture.needsUpdate = true;
  };
  return { texture, paint };
}

function makeDevice() {
  const root = new THREE.Group(); root.name = 'AGNITRA modular proposed device concept';
  const shellMaterial = mat(0xe3e6e2, 0.48, 0.08);
  const darkMaterial = mat(0x26373a, 0.6, 0.18);
  const metalMaterial = mat(0x9ca9a6, 0.3, 0.72);
  const pcbMaterial = new THREE.MeshStandardMaterial({
    color: 0x287153,
    map: createSurfaceTexture('#1d6048', ['#33835b', '#164b3c'], 4, 3),
    roughness: 0.58,
    metalness: 0.12,
  });
  const signalMaterial = new THREE.LineDashedMaterial({ color: 0x65d8d1, dashSize: 0.055, gapSize: 0.045, transparent: true, opacity: 0.68 });

  const switchboard = new THREE.Group(); switchboard.name = 'Adjacent conceptual switchboard · no live wiring';
  switchboard.position.set(-2.78, 0, -0.15); root.add(switchboard);
  box(2.38, 2.8, 0.14, 0xb9c1bd, [0, 0, -0.06], switchboard, { material: shellMaterial, name: 'Switchboard panel shell' });
  box(2.14, 2.55, 0.045, 0x35434a, [0, 0, 0.035], switchboard, { material: darkMaterial, name: 'Closed conceptual switchboard face' });
  box(1.86, 0.26, 0.035, 0x53656a, [0, 0.91, 0.075], switchboard, { material: darkMaterial });
  box(0.7, 0.75, 0.12, 0x73817d, [-0.46, 0.43, 0.12], switchboard, { material: shellMaterial, name: 'Sealed breaker representation · no terminals' });
  box(0.7, 0.75, 0.12, 0x73817d, [0.46, 0.43, 0.12], switchboard, { material: shellMaterial, name: 'Sealed breaker representation · no terminals' });
  for (const x of [-0.46, 0.46]) {
    box(0.32, 0.13, 0.055, 0x344c50, [x, 0.43, 0.205], switchboard, { material: darkMaterial });
    box(0.12, 0.34, 0.11, 0xc3cbc7, [x, 0.18, 0.22], switchboard, { material: shellMaterial, name: 'Insulated breaker toggle concept' });
  }
  for (const x of [-1.02, 1.02]) for (const y of [-1.2, 1.2]) {
    cyl(0.055, 0.055, 0.035, 0x9ca9a6, [x, y, 0.075], switchboard, 10, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
  }
  const switchboardLegend = labelSprite('CONCEPT PANEL · NO LIVE WIRING', 0.14, '#eaf2ef');
  switchboardLegend.position.set(0, 0.91, 0.105); switchboard.add(switchboardLegend);

  const base = new THREE.Group(); base.name = 'Removable enclosure base';
  root.add(base);
  box(2.72, 1.88, 0.14, C.white, [0, 0, -0.52], base, { material: shellMaterial, name: 'Compact enclosure base floor' });
  box(2.64, 1.8, 0.055, 0xced5d1, [0, 0, -0.42], base, { roughness: 0.82, name: 'Interior floor liner' });
  box(2.78, 0.14, 0.92, C.white, [0, 0.87, 0], base, { material: shellMaterial, name: 'Upper enclosure wall' });
  box(2.78, 0.14, 0.92, C.white, [0, -0.87, 0], base, { material: shellMaterial, name: 'Lower enclosure wall' });
  box(0.14, 1.72, 0.92, C.white, [-1.32, 0, 0], base, { material: shellMaterial, name: 'Left enclosure wall' });
  box(0.14, 1.72, 0.92, C.white, [1.32, 0, 0], base, { material: shellMaterial, name: 'Right enclosure wall' });
  for (const x of [-1.12, 1.12]) for (const y of [-0.68, 0.68]) {
    cyl(0.105, 0.105, 0.43, 0xd1d7d2, [x, y, -0.18], base, 12, { rotation: [Math.PI / 2, 0, 0], roughness: 0.75 });
    cyl(0.052, 0.052, 0.035, 0x555f5d, [x, y, 0.095], base, 10, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
  }
  for (const x of [-0.88, -0.44, 0, 0.44, 0.88]) {
    box(0.19, 0.09, 0.26, 0xbfc8c2, [x, 0, -0.22], base, { roughness: 0.78 });
  }

  const lid = new THREE.Group(); lid.name = 'Removable transparent inspection lid';
  root.add(lid);
  const clearMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf1f3ed,
    transparent: true,
    opacity: 0.08,
    roughness: 0.48,
    metalness: 0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  box(2.82, 1.92, 0.065, 0xf1f3ed, [0, 0, 0], lid, { material: clearMaterial, castShadow: false, receiveShadow: false, name: 'Transparent removable lid panel' });
  const lidRim = mat(0xd5dedb, 0.38, 0.16);
  box(2.82, 0.075, 0.075, 0xd5dedb, [0, 0.96, 0.028], lid, { material: lidRim });
  box(2.82, 0.075, 0.075, 0xd5dedb, [0, -0.96, 0.028], lid, { material: lidRim });
  box(0.075, 1.9, 0.075, 0xd5dedb, [-1.37, 0, 0.028], lid, { material: lidRim });
  box(0.075, 1.9, 0.075, 0xd5dedb, [1.37, 0, 0.028], lid, { material: lidRim });
  for (const x of [-1.2, 1.2]) for (const y of [-0.78, 0.78]) {
    cyl(0.085, 0.085, 0.035, 0x7f8985, [x, y, 0.055], lid, 10, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
    box(0.07, 0.012, 0.01, 0x394342, [x, y, 0.078], lid, { metalness: 0.45 });
  }
  lid.position.set(0, 0, 0.53);

  const internals = new THREE.Group(); internals.name = 'Independent internal modules'; root.add(internals);
  const componentGroups = { base, lid, switchboard };
  const initialPositions = new Map();
  const explodedPositions = new Map();
  const addComponent = (id, name, position, parent = internals) => {
    const component = new THREE.Group(); component.name = name;
    component.position.set(...position); parent.add(component);
    componentGroups[id] = component;
    initialPositions.set(id, component.position.clone());
    return component;
  };

  const esp32 = addComponent('esp32', 'ESP32 development board', [-0.65, 0.51, 0.13]);
  box(1.2, 0.58, 0.07, 0x23704f, [0, 0, 0], esp32, { material: pcbMaterial, name: 'ESP32 PCB' });
  box(0.42, 0.32, 0.07, 0x202a2d, [0.03, 0.025, 0.065], esp32, { material: darkMaterial, name: 'ESP32 processor package' });
  box(0.28, 0.46, 0.025, 0xc0c7bf, [-0.41, 0, 0.05], esp32, { material: metalMaterial, name: 'Wi-Fi and Bluetooth antenna zone' });
  box(0.16, 0.24, 0.07, 0x132b2a, [-0.04, -0.2, 0.065], esp32, { material: darkMaterial });
  box(0.2, 0.12, 0.1, 0x263337, [0.42, 0, 0.06], esp32, { material: darkMaterial, name: 'USB connector shell' });
  for (const [x, y, w, h] of [[-0.18, 0.17, 0.14, 0.09], [0.16, -0.17, 0.11, 0.08], [0.29, 0.18, 0.08, 0.06]]) {
    box(w, h, 0.025, 0x374649, [x, y, 0.057], esp32, { material: darkMaterial, name: 'Surface-mount controller component' });
  }
  for (let i = 0; i < 4; i++) {
    const x = -0.19 + i * 0.1;
    box(0.035, 0.055, 0.018, 0xc6b16e, [x, 0.23, 0.056], esp32, { material: metalMaterial, name: 'PCB surface-mount pad' });
  }
  for (let i = 0; i < 8; i++) {
    const x = -0.43 + i * 0.12;
    cyl(0.022, 0.022, 0.12, 0xd3b66b, [x, 0.29, 0.025], esp32, 8, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
    cyl(0.022, 0.022, 0.12, 0xd3b66b, [x, -0.29, 0.025], esp32, 8, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
    box(0.05, 0.05, 0.025, 0xddd8c5, [x, 0.2, 0.05], esp32, { metalness: 0.42 });
    box(0.065, 0.04, 0.025, 0x272d2e, [x, -0.18, 0.05], esp32, { material: darkMaterial });
  }
  explodedPositions.set('esp32', [-0.82, 1.62, 0.72]);

  const currentSensor = addComponent('current-sensor', 'Switchboard-mounted current sensor concept', [-2.78, -0.42, 0.1], root);
  const ctModel = new THREE.Group(); ctModel.name = 'Clamp-on CT concept (standalone, no conductor)';
  currentSensor.add(ctModel);
  box(0.72, 0.42, 0.07, 0x226648, [0, -0.13, 0], ctModel, { material: pcbMaterial });
  const ctRing = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.065, 10, 28, Math.PI * 1.68), mat(0x354b51, 0.58, 0.16));
  ctRing.position.set(0, 0.13, 0.09); ctModel.add(ctRing);
  box(0.19, 0.16, 0.14, 0x56686a, [0.22, -0.09, 0.08], ctModel, { roughness: 0.55 });
  box(0.13, 0.12, 0.06, 0x202b2c, [-0.18, -0.12, 0.07], ctModel, { material: darkMaterial });
  const acsModel = new THREE.Group(); acsModel.name = 'ACS712 board-mounted Hall-effect sensor concept';
  currentSensor.add(acsModel);
  box(0.76, 0.5, 0.07, 0x236b4c, [0, 0, 0], acsModel, { material: pcbMaterial });
  box(0.29, 0.26, 0.17, 0x202729, [0, 0.03, 0.11], acsModel, { material: darkMaterial, name: 'ACS712 Hall-effect package' });
  for (const x of [-0.27, 0.27]) {
    box(0.15, 0.32, 0.18, 0x283c42, [x, -0.02, 0.11], acsModel, { material: darkMaterial });
    for (const y of [-0.1, 0.04]) cyl(0.026, 0.026, 0.07, 0xd0b168, [x, y, 0.2], acsModel, 8, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
  }
  const currentIndicatorMaterial = new THREE.MeshStandardMaterial({ color: 0x55e6c1, emissive: 0x55e6c1, emissiveIntensity: 0.08 });
  sphere(0.045, 0x55e6c1, [0.25, 0.15, 0.095], ctModel, { material: currentIndicatorMaterial });
  sphere(0.045, 0x55e6c1, [0.25, 0.15, 0.095], acsModel, { material: currentIndicatorMaterial });
  acsModel.visible = false;
  explodedPositions.set('current-sensor', [-2.78, 1.72, 0.74]);

  const ds18b20 = addComponent('ds18b20', 'Switchboard-mounted joint temperature probe concept', [-2.78, -0.98, 0.1], root);
  box(0.34, 0.24, 0.06, 0x28704f, [0, -0.2, 0], ds18b20, { material: pcbMaterial, name: 'Temperature sensor interface board' });
  cyl(0.058, 0.058, 0.56, 0x9ea9a7, [0, 0.08, 0.08], ds18b20, 16, { rotation: [0, 0, Math.PI / 2], material: metalMaterial, name: 'Stainless temperature probe' });
  sphere(0.064, 0xc4cdca, [0.29, 0.08, 0.08], ds18b20, { material: metalMaterial, name: 'Probe tip' });
  cyl(0.08, 0.08, 0.09, 0x65706d, [-0.22, 0.08, 0.08], ds18b20, 16, { rotation: [0, 0, Math.PI / 2], material: darkMaterial });
  const thermalMaterial = new THREE.MeshStandardMaterial({ color: 0x93d9ce, emissive: 0x22584d, emissiveIntensity: 0.18 });
  sphere(0.038, 0x93d9ce, [-0.07, -0.2, 0.06], ds18b20, { material: thermalMaterial });
  const probeCollar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 8, 24), metalMaterial);
  probeCollar.position.set(0.19, 0.08, 0.08); probeCollar.rotation.y = Math.PI / 2; ds18b20.add(probeCollar);
  explodedPositions.set('ds18b20', [-2.78, -1.72, 0.74]);

  const dht22 = addComponent('dht22', 'DHT22 ambient sensor concept', [-0.03, -0.49, 0.13]);
  box(0.43, 0.49, 0.06, 0x28704f, [0, 0, 0], dht22, { material: pcbMaterial });
  box(0.36, 0.43, 0.12, 0xe9e8df, [0, 0.01, 0.08], dht22, { roughness: 0.68 });
  for (let row = 0; row < 4; row++) for (let column = 0; column < 3; column++) {
    sphere(0.022, 0x9a9f99, [-0.09 + column * 0.09, 0.13 - row * 0.085, 0.15], dht22, { roughness: 0.8 });
  }
  box(0.12, 0.06, 0.035, 0xd2d4cb, [0, -0.2, 0.12], dht22, { roughness: 0.78 });
  const ambientMaterial = new THREE.MeshStandardMaterial({ color: 0x77d8d1, emissive: 0x1f5555, emissiveIntensity: 0.16 });
  sphere(0.03, 0x77d8d1, [0.14, -0.2, 0.14], dht22, { material: ambientMaterial });
  explodedPositions.set('dht22', [-0.02, -1.45, 0.69]);

  const relay = addComponent('relay', '5V relay module concept (visual only)', [-0.82, -0.47, 0.13]);
  box(0.72, 0.48, 0.06, 0x286c71, [0, 0, 0], relay, { roughness: 0.55 });
  box(0.37, 0.34, 0.25, 0x285071, [-0.1, 0.035, 0.14], relay, { roughness: 0.48 });
  box(0.2, 0.3, 0.18, 0x25383d, [0.26, -0.02, 0.12], relay, { material: darkMaterial });
  for (const y of [-0.1, 0.04, 0.18]) cyl(0.045, 0.045, 0.045, 0xc6b57d, [0.26, y, 0.23], relay, 10, { rotation: [Math.PI / 2, 0, 0], metalness: 0.55 });
  for (const x of [-0.18, -0.02, 0.14, 0.3]) box(0.055, 0.06, 0.06, 0xd3b76d, [x, -0.21, 0.075], relay, { metalness: 0.62 });
  explodedPositions.set('relay', [-1.5, -0.35, 0.68]);

  const buzzer = addComponent('buzzer', 'Piezo buzzer indicator (optional browser audio)', [0.47, -0.49, 0.13]);
  box(0.42, 0.42, 0.06, 0x226346, [0, 0, 0], buzzer, { material: pcbMaterial });
  cyl(0.19, 0.19, 0.14, 0x22292c, [0, 0, 0.13], buzzer, 20, { rotation: [Math.PI / 2, 0, 0], material: darkMaterial });
  cyl(0.145, 0.145, 0.025, 0x111819, [0, 0, 0.21], buzzer, 20, { rotation: [Math.PI / 2, 0, 0], material: darkMaterial });
  const buzzerRingMaterial = new THREE.MeshStandardMaterial({ color: 0xf06c61, emissive: 0xf06c61, emissiveIntensity: 0.04, transparent: true, opacity: 0.5 });
  const buzzerRing = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.018, 8, 32), buzzerRingMaterial);
  buzzerRing.position.z = 0.22; buzzer.add(buzzerRing);
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4, x = Math.cos(angle) * 0.075, y = Math.sin(angle) * 0.075;
    sphere(0.013, 0x65706d, [x, y, 0.228], buzzer, { material: metalMaterial });
  }
  explodedPositions.set('buzzer', [0.3, -1.12, 0.68]);

  const leds = addComponent('leds', 'Green, yellow and red status indicators', [-0.64, -0.68, 0.14]);
  box(0.96, 0.18, 0.055, 0x26704e, [0, 0, 0], leds, { material: pcbMaterial });
  const ledMaterials = {
    normal: new THREE.MeshStandardMaterial({ color: 0x5ae69c, emissive: 0x5ae69c, emissiveIntensity: 0.06 }),
    warning: new THREE.MeshStandardMaterial({ color: 0xffc857, emissive: 0xffc857, emissiveIntensity: 0.05 }),
    alert: new THREE.MeshStandardMaterial({ color: 0xff625a, emissive: 0xff625a, emissiveIntensity: 0.05 }),
  };
  const ledBulbs = {};
  const ledEntries = [['normal', 0x5ae69c], ['warning', 0xffc857], ['alert', 0xff625a]];
  for (const [index, [id, color]] of ledEntries.entries()) {
    const led = new THREE.Group(); led.name = `${id} status LED`; led.position.set(-0.3 + index * 0.3, 0, 0.04); leds.add(led);
    cyl(0.075, 0.075, 0.05, 0x3f4b47, [0, 0, 0.015], led, 12, { rotation: [Math.PI / 2, 0, 0], material: darkMaterial });
    sphere(0.067, color, [0, 0, 0.08], led, { material: ledMaterials[id] });
    ledBulbs[id] = ledMaterials[id];
  }
  explodedPositions.set('leds', [-0.72, -1.86, 0.69]);

  const oled = makeOled();
  const oledModule = addComponent('oled', '0.96-inch OLED display module', [0.88, -0.5, 0.13]);
  box(0.84, 0.61, 0.06, 0x216546, [0, 0, 0], oledModule, { material: pcbMaterial });
  box(0.78, 0.54, 0.045, 0x172326, [0, 0, 0.045], oledModule, { material: darkMaterial });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.45), new THREE.MeshBasicMaterial({ map: oled.texture, toneMapped: false }));
  screen.position.set(0, 0, 0.073); oledModule.add(screen);
  for (const x of [-0.34, 0.34]) for (const y of [-0.23, 0.23]) {
    cyl(0.025, 0.025, 0.04, 0xb9c2bd, [x, y, 0.05], oledModule, 8, { rotation: [Math.PI / 2, 0, 0], material: metalMaterial });
  }
  explodedPositions.set('oled', [1.4, -1.13, 0.68]);

  const power = addComponent('power', '5V USB power adapter representation', [1.02, 0.49, 0.13]);
  const adapterMaterial = mat(0xf0f0e9, 0.44, 0.08);
  box(0.48, 0.48, 0.43, 0xf0f0e9, [0, 0, 0], power, { material: adapterMaterial, name: '5V USB adapter housing' });
  box(0.2, 0.12, 0.035, 0x172427, [0, 0.04, 0.22], power, { material: darkMaterial, name: 'USB output port' });
  box(0.13, 0.035, 0.013, 0x9ba9a4, [0, 0.04, 0.245], power, { material: metalMaterial });
  box(0.18, 0.07, 0.025, 0xbfc8c1, [0, -0.14, 0.22], power, { roughness: 0.8 });
  explodedPositions.set('power', [1.55, 0.58, 0.69]);

  const labelGroup = new THREE.Group(); labelGroup.name = 'Inspection labels';
  root.add(labelGroup);
  const labelText = {
    switchboard: 'ADJACENT CONCEPT SWITCHBOARD',
    base: 'ENCLOSURE BASE',
    lid: 'REMOVABLE CLEAR LID',
    esp32: 'ESP32 · WI-FI / BLE',
    'current-sensor': 'CURRENT SENSOR · SWITCHBOARD',
    ds18b20: 'DS18B20 · SWITCHBOARD JOINT TEMP',
    dht22: 'DHT22 · AMBIENT / HUMIDITY',
    relay: '5V RELAY · VISUAL ONLY',
    buzzer: 'PIEZO · OPTIONAL AUDIO',
    leds: 'GREEN / YELLOW / RED LEDs',
    oled: '0.96-INCH OLED',
    power: '5V USB ADAPTER',
  };
  const labelOffsets = {
    switchboard: [0, 1.52, 0.12], base: [0, -1.08, 0.62], lid: [0, 1.08, 0.12], esp32: [0, 0.42, 0.15],
    'current-sensor': [0, 0.46, 0.2], ds18b20: [0, 0.55, 0.18], dht22: [0, 0.47, 0.18],
    relay: [0, 0.46, 0.18], buzzer: [0, 0.42, 0.2], leds: [0, 0.3, 0.15],
    oled: [0, 0.44, 0.18], power: [0, 0.44, 0.18],
  };
  const labels = new Map();
  for (const [id, text] of Object.entries(labelText)) {
    const sprite = labelSprite(text, 0.24, '#f2e8d6');
    sprite.name = `${text} label`; labelGroup.add(sprite); labels.set(id, sprite);
  }

  const focusLight = new THREE.PointLight(0x63e1dd, 0, 2.6, 2);
  root.add(focusLight);
  let selectedComponent = 'esp32';
  let sensorVariant = 'ct';
  let deviceView = 'closed';
  let latestData = { minute: 0, current: 0, temperature: 0, expected: 0, ambient: 0, zScore: 0, alertState: 'normal' };
  const selectedLabelPosition = new THREE.Vector3();
  function updateSelection() {
    const selected = componentGroups[selectedComponent];
    focusLight.visible = Boolean(selected && selected.visible);
    if (selected) {
      focusLight.position.copy(selected.position).add(new THREE.Vector3(0, 0.22, 0.48));
    }
    for (const [id, sprite] of labels) {
      const component = componentGroups[id];
      const offset = labelOffsets[id];
      sprite.visible = deviceView === 'exploded' || id === selectedComponent;
      if (component && offset) {
        selectedLabelPosition.copy(component.position).add(new THREE.Vector3(...offset));
        sprite.position.copy(selectedLabelPosition);
      }
    }
    const selectedSprite = labels.get(selectedComponent);
    if (selectedSprite) selectedSprite.visible = true;
  }

  const signalGroup = new THREE.Group(); signalGroup.name = 'Animated conceptual data signals (not electrical wiring)';
  root.add(signalGroup);
  const signalDefinitions = [
    { source: 'current-sensor', offset: 0.02 },
    { source: 'ds18b20', offset: 0.34 },
    { source: 'dht22', offset: 0.67 },
  ];
  const signalPaths = signalDefinitions.map(({ source, offset }) => {
    const line = new THREE.Line(new THREE.BufferGeometry(), signalMaterial);
    line.name = `Conceptual ${source} data path`; signalGroup.add(line);
    const particleMaterial = new THREE.MeshBasicMaterial({ color: 0x65d8d1, toneMapped: false });
    const particle = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), particleMaterial);
    signalGroup.add(particle);
    return { source, offset, line, particle, curve: null };
  });
  function updateSignalPaths() {
    for (const path of signalPaths) {
      const source = componentGroups[path.source].position.clone();
      const target = componentGroups.esp32.position.clone();
      const start = source.add(new THREE.Vector3(0.05, 0, 0.28));
      const end = target.add(new THREE.Vector3(0, -0.12, 0.22));
      const control = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.18, 0.28));
      path.curve = new THREE.QuadraticBezierCurve3(start, control, end);
      path.line.geometry.dispose();
      path.line.geometry = new THREE.BufferGeometry().setFromPoints(path.curve.getPoints(24));
      path.line.computeLineDistances();
    }
  }
  function setSensorVariant(next) {
    sensorVariant = next === 'acs712' ? 'acs712' : 'ct';
    ctModel.visible = sensorVariant === 'ct';
    acsModel.visible = sensorVariant === 'acs712';
    updateSelection();
    return sensorVariant;
  }
  function setView(next) {
    deviceView = next;
    internals.visible = true;
    lid.visible = true;
    const exploded = next === 'exploded';
    const isOpen = next === 'open' || exploded;
    const isTransparent = next === 'transparent';
    clearMaterial.opacity = isTransparent ? 0.025 : isOpen ? 0.06 : 0.08;
    lid.position.set(0, exploded ? 2.55 : isOpen ? 2.05 : 0, exploded ? 0.78 : isOpen ? 0.58 : 0.53);
    for (const [id, position] of initialPositions) {
      componentGroups[id].position.copy(exploded ? new THREE.Vector3(...explodedPositions.get(id)) : position);
    }
    updateSignalPaths();
    updateSelection();
    return deviceView;
  }
  function selectComponent(id) {
    if (!componentGroups[id]) return selectedComponent;
    selectedComponent = id;
    updateSelection();
    return selectedComponent;
  }
  function update(data) {
    latestData = data;
    oled.paint(data);
    const state = data.alertState || 'normal';
    const activeLed = state === 'alert' ? 'alert' : state === 'warning' || state === 'watch' ? 'warning' : 'normal';
    for (const [id, material] of Object.entries(ledMaterials)) {
      material.emissiveIntensity = id === activeLed ? 0.92 : 0.05;
    }
    const temperatureRatio = THREE.MathUtils.clamp((data.temperature - 25) / 55, 0, 1);
    thermalMaterial.emissive.setRGB(0.12 + temperatureRatio * 0.72, 0.25 - temperatureRatio * 0.12, 0.28 - temperatureRatio * 0.18);
    thermalMaterial.emissiveIntensity = 0.16 + temperatureRatio * 0.46;
    ambientMaterial.emissiveIntensity = 0.12 + THREE.MathUtils.clamp((data.ambient - 20) / 40, 0, 1) * 0.28;
    currentIndicatorMaterial.emissiveIntensity = 0.12 + THREE.MathUtils.clamp(data.current / 16, 0, 1) * 0.45;
  }
  function animate(now) {
    const active = latestData.alertState === 'alert' || latestData.alertState === 'warning';
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
    buzzerRingMaterial.emissiveIntensity = active ? 0.25 + pulse * 1.25 : 0.04;
    buzzerRingMaterial.opacity = active ? 0.45 + pulse * 0.5 : 0.35;
    buzzerRing.scale.setScalar(active ? 1 + pulse * 0.13 : 1);
    focusLight.intensity = selectedComponent ? 1.05 + pulse * 0.3 : 0;
    const minute = Number.isFinite(latestData.minute) ? latestData.minute : 0;
    const stateColor = latestData.alertState === 'alert' ? 0xff625a : latestData.alertState === 'warning' ? 0xffc857 : 0x65d8d1;
    for (const path of signalPaths) {
      const progress = (minute * 0.035 + now * 0.000035 + path.offset) % 1;
      path.particle.position.copy(path.curve.getPointAt(progress));
      path.particle.material.color.setHex(stateColor);
      path.particle.visible = true;
    }
  }
  setSensorVariant(sensorVariant);
  setView('closed');
  updateSelection();
  return {
    group: root,
    update,
    animate,
    setView,
    setSensorVariant,
    selectComponent,
  };
}
function ledMatColor(target, color) { target.color.setHex(color); target.emissive.setHex(color); }

const leafMaterial = new THREE.MeshStandardMaterial({ color:0xffffff, vertexColors:true, roughness:0.58, side:THREE.DoubleSide });
const veinMaterial = new THREE.LineBasicMaterial({ color:0xa7c982, transparent:true, opacity:0.8 });
function createLeaf(length, width, style, shade, showVein = true) {
  const rows=14,columns=8,positions=[],colors=[],indices=[];
  const palette=style==='fern'?['#245b38','#4d9853']:style==='upright'?['#286341','#63a95e']:['#235a35','#66a755'];
  const base=new THREE.Color(palette[0]).offsetHSL((shade-0.5)*0.06,0,(shade-0.5)*0.1);
  const tip=new THREE.Color(palette[1]).offsetHSL((shade-0.5)*0.04,0,0.04);
  for(let row=0;row<=rows;row++){
    const t=row/rows,profile=Math.pow(Math.max(0,Math.sin(Math.PI*t)),style==='fern'?0.9:0.68);
    const notch=style==='lobed'?1-0.22*Math.pow(Math.max(0,Math.sin((t*4.5+0.15)*Math.PI)),10):1;
    for(let col=0;col<=columns;col++){
      const side=col/columns*2-1,halfWidth=width*0.5*profile*notch;
      const ridge=(1-side*side)*Math.sin(Math.PI*t)*width*0.11;
      positions.push(side*halfWidth,t*length,ridge+Math.sin(Math.PI*t)*width*0.035);
      const color=base.clone().lerp(tip,Math.min(1,t*0.62+Math.abs(side)*0.18));
      color.multiplyScalar(1-Math.abs(side)*0.12);
      colors.push(color.r,color.g,color.b);
      if(row<rows&&col<columns){
        const a=row*(columns+1)+col,b=a+columns+1;
        indices.push(a,b,a+1,b,b+1,a+1);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  const group=new THREE.Group(),blade=new THREE.Mesh(geometry,leafMaterial);
  blade.castShadow=true; blade.receiveShadow=true; group.add(blade);
  if(showVein){
    const points=[];
    for(let i=0;i<=10;i++){const t=i/10;points.push(new THREE.Vector3(0,t*length,Math.sin(Math.PI*t)*width*0.15+0.004));}
    const vein=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),veinMaterial);
    vein.renderOrder=1; group.add(vein);
  }
  return group;
}
function createPlant(parent, x, z, scale = 1, style = 'broad', phase = 0) {
  const plant=new THREE.Group(); plant.position.set(x,-0.35-0.045*scale,z); plant.scale.setScalar(scale); parent.add(plant);
  const animatedLeaves=[],animatedStems=[];
  const terracotta=new THREE.MeshStandardMaterial({color:0x985e43,roughness:0.78});
  cyl(0.32,0.29,0.07,0x76513d,[0,0.08,0],plant,32,{roughness:0.82});
  cyl(0.275,0.205,0.46,0x985e43,[0,0.33,0],plant,32,{material:terracotta});
  const lip=new THREE.Mesh(new THREE.TorusGeometry(0.278,0.025,10,40),terracotta); lip.rotation.x=Math.PI/2; lip.position.y=0.56; plant.add(lip);
  const potBand=new THREE.Mesh(new THREE.TorusGeometry(0.244,0.012,8,36),new THREE.MeshStandardMaterial({color:0xc38a61,roughness:0.65}));
  potBand.rotation.x=Math.PI/2; potBand.position.y=0.3; plant.add(potBand);
  cyl(0.223,0.223,0.035,0x362b20,[0,0.55,0],plant,28,{roughness:1});
  const pebbles=[0x75634a,0x96815e,0x4e4939,0x8b7654];
  for(let i=0;i<13;i++){
    const a=i*2.399,r=0.045+(i%3)*0.048;
    sphere(0.025+(i%2)*0.008,pebbles[i%pebbles.length],[Math.cos(a)*r,0.579,Math.sin(a)*r],plant,{roughness:1,castShadow:false});
  }
  const crown=new THREE.Vector3(0,0.57,0),stemColor=0x376b3e;
  const createStem=(index,amplitude)=>{
    const stem=new THREE.Group();stem.position.copy(crown);plant.add(stem);
    animatedStems.push({stem,phase:phase+index*1.13,amplitude,euler:new THREE.Euler()});
    return stem;
  };
  const addLeaf=(parentGroup,origin,direction,length,width,index,showVein=true)=>{
    const leaf=createLeaf(length,width,style,(index%7)/6,showVein);
    leaf.position.copy(origin); leaf.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.clone().normalize());
    parentGroup.add(leaf);
    animatedLeaves.push({
      leaf,rest:leaf.quaternion.clone(),phase:phase+index*1.71,
      amplitude:style==='fern'?0.32:0.28,euler:new THREE.Euler(),bend:new THREE.Quaternion(),
    });
  };
  if(style==='fern'){
    const fronds=6;
    for(let i=0;i<fronds;i++){
      const angle=i/fronds*Math.PI*2,radial=new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
      const frond=createStem(i,0.48);
      const tip=new THREE.Vector3(radial.x*0.42,1.18+(i%3)*0.13,radial.z*0.42);
      barBetween([0,0,0],tip.toArray(),0.014,stemColor,frond);
      for(let j=1;j<=6;j++){
        const t=j/7,origin=tip.clone().multiplyScalar(t),spread=Math.sin(t*Math.PI)*0.34;
        for(const side of [-1,1]){
          const direction=new THREE.Vector3(radial.x*0.68+Math.sin(angle+side*1.45)*0.62,0.18,radial.z*0.68+Math.cos(angle+side*1.45)*0.62);
          addLeaf(frond,origin,direction,spread+0.12,0.105,i+j+side,false);
        }
      }
    }
  }else{
    const shoots=style==='upright'?9:8;
    for(let i=0;i<shoots;i++){
      const angle=i/shoots*Math.PI*2+(phase*0.3),radial=new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
      const shoot=createStem(i,style==='upright'?0.34:0.4);
      const stemTip=new THREE.Vector3(radial.x*0.16,0.86+(i%4)*0.12,radial.z*0.16);
      barBetween([0,0,0],stemTip.toArray(),0.013,stemColor,shoot);
      for(let j=1;j<=2;j++){
        const t=j/3,origin=stemTip.clone().multiplyScalar(t),side=j%2?1:-1;
        const leafDirection=new THREE.Vector3(radial.x*0.82-Math.sin(angle+side*0.82)*0.5,0.25+0.12*j,radial.z*0.82+Math.cos(angle+side*0.82)*0.5);
        const broad=style==='upright'?0.22:0.27;
        addLeaf(shoot,origin,leafDirection,0.44+(i%3)*0.055,broad,i+j);
      }
      const crownDirection=new THREE.Vector3(radial.x*0.28,0.94,radial.z*0.28);
      addLeaf(shoot,stemTip,crownDirection,0.56+(i%2)*0.08,style==='upright'?0.18:0.24,i+3);
    }
  }
  return {
    update(time){
      const breeze=Math.sin(time*0.0021+phase),gust=Math.sin(time*0.00073+phase*1.9);
      animatedStems.forEach((item)=>{
        const branchWind=Math.sin(time*0.0021+item.phase*0.24)*0.66+Math.sin(time*0.00073+item.phase*0.52)*0.34;
        const wind=branchWind*item.amplitude;
        item.euler.set(wind*0.54,wind*0.14,wind*1.08,'XYZ');
        item.stem.rotation.copy(item.euler);
      });
      animatedLeaves.forEach((item)=>{
        const flutter=Math.sin(time*0.0032+item.phase)*0.4;
        const wind=(breeze*0.58+gust*0.25+flutter)*item.amplitude;
        item.euler.set(wind*0.75,wind*0.45,wind*1.7,'XYZ');
        item.bend.setFromEuler(item.euler);
        item.leaf.quaternion.copy(item.rest).multiply(item.bend);
      });
    },
  };
}
function createSofa(parent, x, z, angle = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = angle; parent.add(g);
  const fabric = new THREE.MeshStandardMaterial({map:createSurfaceTexture('#6e8791',['#9aa9a9','#526976'],4,3),roughness:0.94});
  const throwFabric = new THREE.MeshStandardMaterial({map:createSurfaceTexture('#b77d57',['#d8ae85','#875843'],3,2),roughness:0.97});
  const wood = new THREE.MeshStandardMaterial({map:createSurfaceTexture('#644832',['#94704b','#3e3028'],3,2),roughness:0.78});
  box(2.72, 0.34, 0.88, 0xffffff, [0, 0.3, 0], g, { material:wood });
  box(2.56, 0.68, 0.72, 0xffffff, [0, 0.75, -0.32], g, { material:wood });
  box(0.32, 0.72, 1.02, 0xffffff, [-1.2, 0.7, 0], g, { material:wood });
  box(0.32, 0.72, 1.02, 0xffffff, [1.2, 0.7, 0], g, { material:wood });
  for(const px of [-0.82,0,0.82]){
    box(0.78,0.2,0.63,0xffffff,[px,0.54,0.13],g,{material:fabric});
    createCushion(g,0.74,0.46,0.24,[px,0.84,0.16],fabric,{rotation:(px%2)*0.05,seamColor:0xb8c5c3});
    box(0.72,0.018,0.018,0xb7c4c0,[px,0.57,0.45],g,{material:new THREE.MeshStandardMaterial({color:0xb7c4c0,roughness:0.8})});
  }
  createCushion(g,0.42,0.36,0.15,[-0.76,0.71,0.18],throwFabric,{flat:true,rotation:-0.38,seamColor:0xe1b892});
  for (const px of [-1, 1]) for (const pz of [-0.28, 0.28]) cyl(0.055, 0.055, 0.24, 0x412f27, [px, 0.18, pz], g, 12);
  const tuftMaterial = new THREE.MeshStandardMaterial({ color:0xb8c5c3, roughness:0.8 });
  for (const px of [-0.7, 0, 0.7]) for (const py of [0.68, 0.88]) sphere(0.025,0xb8c5c3,[px,py,0.055],g,{material:tuftMaterial,castShadow:false});
}
function createBed(parent, x, z, angle = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  g.rotation.y = angle;
  const linen=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#e3dfd5',['#ffffff','#c3c4bd'],4,4),roughness:0.98});
  const quilt=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#768e95',['#aab8b6','#526d77'],5,3),roughness:0.96});
  box(3.5, 0.32, 2.65, 0x6f4e3c, [0, 0.22, 0], g);
  for (const px of [-1.52,1.52]) for (const pz of [-1.12,1.12]) box(0.14,0.16,0.14,0x563a2d,[px,0.14,pz],g);
  box(3.35, 0.28, 2.48, 0xffffff, [0, 0.54, 0], g,{material:linen});
  createQuilt(g,3.8,-0.34,1.58,0.705,quilt);
  createCushion(g,1.15,0.64,0.2,[-0.75,0.8,-0.77],linen,{flat:true,seamColor:0xc2c3bc});
  createCushion(g,1.15,0.64,0.2,[0.75,0.8,-0.77],linen,{flat:true,seamColor:0xc2c3bc});
  box(3.58, 1.5, 0.22, 0x73513e, [0, 0.91, -1.4], g);
  for(const px of [-1.55,1.55]) box(0.18,0.1,0.16,0x563a2d,[px,0.11,-1.4],g);
  const nightstandWood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#775b48',['#a18161','#513a2d'],3,2),roughness:0.82});
  for(const px of [-2.25,2.25]){
    box(0.76,0.68,0.72,0xffffff,[px,0.4,-1.2],g,{material:nightstandWood});
    box(0.78,0.08,0.74,0x684a37,[px,0.76,-1.2],g,{material:nightstandWood});
    for(const drawerY of [0.26,0.48]){
      box(0.56,0.17,0.025,0x8c6b4e,[px,drawerY,-0.82],g,{material:nightstandWood});
      sphere(0.025,0xc39c68,[px,drawerY,-0.795],g,{metalness:0.5});
    }
  }
  for (const px of [-2.25, 2.25]) {
    cyl(0.18,0.2,0.08,0x76583f,[px,0.77,-1.2],g,16);
    cyl(0.035,0.035,0.28,0xc39c68,[px,0.94,-1.2],g,10);
    const shade=new THREE.MeshStandardMaterial({color:0xf0d39a,emissive:0xffbb60,emissiveIntensity:0.9,roughness:0.55});
    cyl(0.2,0.12,0.27,0xf0d39a,[px,1.2,-1.2],g,20,{material:shade});
  }
}
function createDiningChair(parent,x,z,angle=0) {
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=angle;parent.add(g);
  const wood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#755438',['#a17a52','#50392d'],3,2),roughness:0.82});
  const upholstery=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#a98d70',['#c6ad8d','#866f59'],3,3),roughness:0.96});
  box(0.48,0.09,0.48,0xffffff,[0,0.5,0],g,{material:wood});
  box(0.43,0.07,0.43,0xffffff,[0,0.58,0.015],g,{material:upholstery});
  box(0.48,0.56,0.09,0xffffff,[0,0.84,-0.2],g,{material:wood});
  box(0.37,0.36,0.025,0xffffff,[0,0.85,-0.148],g,{material:upholstery});
  for(const dx of [-0.19,0.19])for(const dz of [-0.19,0.19])box(0.055,0.44,0.055,0xffffff,[dx,0.28,dz],g,{material:wood});
  for(const dx of [-0.19,0.19])box(0.045,0.42,0.045,0xffffff,[dx,0.8,-0.2],g,{material:wood});
  box(0.38,0.055,0.055,0xffffff,[0,0.99,-0.2],g,{material:wood});
  for(const dx of [-0.14,0,0.14])sphere(0.018,0xd7c8aa,[dx,0.85,-0.128],g,{material:wood,castShadow:false});
}
function createHouse() {
  const house = new THREE.Group(); house.name = 'Compact Indian single-floor home';
  const houseBase = new THREE.Group(); house.add(houseBase);
  const environment = new THREE.Group(); house.add(environment);
  const plants = [];
  const floors = new THREE.Group(); house.add(floors);
  const walls = new THREE.Group(); house.add(walls);
  const frontWall = new THREE.Group(); house.add(frontWall);
  const roof = new THREE.Group(); house.add(roof);
  const furniture = new THREE.Group(); house.add(furniture);
  const decor = new THREE.Group(); house.add(decor);
  const wallTexture = createSurfaceTexture('#e6d8c0', ['#c5b394', '#f4e9d4', '#d2c3a9'], 2, 2);
  const lawnTexture = createSurfaceTexture('#596b50', ['#839068', '#34493e', '#a09866'], 7, 6);
  const wallMaterial = new THREE.MeshStandardMaterial({ map: wallTexture, roughness: 0.92 });
  const partitionMaterial = new THREE.MeshStandardMaterial({ map: wallTexture, color: 0xe7ddca, roughness: 0.9 });
  const lawnMaterial = new THREE.MeshStandardMaterial({ map: lawnTexture, roughness: 0.96 });
  const floorMaterials = [mat(0xcbbd9f), mat(0xc8beaa), mat(0x9faaa0), mat(0xc8bcac), mat(0xc5b59d)];
  const wallMeshes = [];
  const addWall = (target, dims, pos, color = wallMaterial, name = 'Plastered house wall') => {
    const m = box(...dims, 0xffffff, pos, target, { material: color, name }); wallMeshes.push(m); return m;
  };
  box(15.4, 0.26, 11.3, C.concrete, [0, -0.16, 0], houseBase);
  box(18, 0.18, 16, C.lawn, [0, -0.44, 0], environment, { material: lawnMaterial });
  box(18, 0.12, 2.6, 0x706d65, [0, -0.31, 8.2], environment);
  box(3.4, 0.1, 5.2, 0xb4ad9a, [0, -0.25, 6.8], environment);
  // A small planted entry strip and modest boundary edge.
  box(16, 0.3, 0.4, 0xa79f8e, [0, -0.18, 5.85], environment);
  for (let i = -3; i <= 3; i++) {
    box(1.7, 0.055, 0.9, i % 2 ? 0xbeb39f : 0xd0c2aa, [i * 1.15, -0.18, 6.9], environment, { roughness: 0.92 });
  }
  for (const x of [-7.8, 7.8]) box(0.12, 0.5, 12.1, 0x8b897f, [x, 0, 0], environment);
  // Five compact room floor zones with restrained tile/grout detail.
  const roomFloors = [
    [-3.5, -2.45, 6.8, 4.65, floorMaterials[0]], [3.5, -2.45, 6.8, 4.65, floorMaterials[1]],
    [-3.5, 2.42, 6.8, 4.58, floorMaterials[2]], [1.55, 2.42, 3.05, 4.58, floorMaterials[3]], [5, 2.42, 3.7, 4.58, floorMaterials[4]],
  ];
  roomFloors.forEach(([x,z,w,d,material]) => box(w, 0.09, d, 0xffffff, [x, 0.015, z], floors, { material }));
  for (let z = -4.65; z <= 4.6; z += 0.72) {
    box(14, 0.008, 0.014, 0xb7aa91, [0, 0.068, z], floors);
  }
  for (let x = -6.7; x <= 6.7; x += 0.78) box(0.014, 0.008, 9.35, 0xb7aa91, [x, 0.068, 0], floors);

  // Rebuilt perimeter walls use real openings; the facade can be hidden for the interior cutaway.
  addWall(walls, [14.2, 3.35, 0.28], [0, 1.67, -5.25], wallMaterial, 'Rear plaster wall');
  const sideWindowCenters = [-2.6, 2.45];
  for (const [side, name] of [[-1, 'Left'], [1, 'Right']]) {
    let wallStart = -5.25;
    for (const center of sideWindowCenters) {
      const openingStart = center - 0.74, openingEnd = center + 0.74;
      addWall(walls, [0.28, 3.35, openingStart - wallStart], [side * 7.1, 1.67, (openingStart + wallStart) / 2], wallMaterial, `${name} side wall`);
      addWall(walls, [0.28, 1.4, 1.48], [side * 7.1, 0.7, center], wallMaterial, `${name} side wall below window`);
      addWall(walls, [0.28, 0.75, 1.48], [side * 7.1, 2.975, center], wallMaterial, `${name} side wall above window`);
      wallStart = openingEnd;
    }
    addWall(walls, [0.28, 3.35, 5.25 - wallStart], [side * 7.1, 1.67, (5.25 + wallStart) / 2], wallMaterial, `${name} side wall`);
  }
  const sideTrim = mat(0xe5d7c0, 0.82);
  const sideSill = mat(0xb98765, 0.76);
  const sideGlass = new THREE.MeshStandardMaterial({
    color: 0x527b8b, roughness: 0.28, metalness: 0.12,
    emissive: 0x10232b, side: THREE.DoubleSide,
  });
  for (const side of [-1, 1]) {
    const faceX = side * 7.255;
    box(0.075, 0.18, 10.35, 0xc3ac8e, [faceX, 0.1, 0], walls, { roughness: 0.82 });
    box(0.075, 0.11, 10.35, 0xe5d7c0, [faceX, 3.22, 0], walls, { material: sideTrim });
    for (const z of sideWindowCenters) {
      box(0.04, 1.12, 1.36, sideGlass, [side * 7.265, 2, z], walls);
      box(0.09, 0.09, 1.72, sideTrim, [side * 7.29, 2.65, z], walls);
      box(0.09, 0.09, 1.72, sideTrim, [side * 7.29, 1.35, z], walls);
      for (const offset of [-0.82, 0.82]) {
        box(0.09, 1.4, 0.09, sideTrim, [side * 7.29, 2, z + offset], walls);
      }
      box(0.22, 0.08, 1.86, sideSill, [side * 7.31, 1.36, z], walls);
      box(0.045, 1.04, 0.035, sideTrim, [side * 7.315, 2, z], walls);
      box(0.045, 0.035, 1.3, sideTrim, [side * 7.315, 2, z], walls);
    }
  }
  box(14.2, 0.18, 0.075, sideSill, [0, 0.1, -5.43], walls);
  box(14.2, 0.11, 0.075, sideTrim, [0, 3.22, -5.43], walls);
  // Interior partitions with broad doorway gaps. No electrical conduit, outlet wiring, or circuits are drawn.
  addWall(walls, [0.18, 3.15, 2.65], [0, 1.58, -3.93], partitionMaterial, 'Interior partition');
  addWall(walls, [0.18, 3.15, 2.1], [0, 1.58, -0.9], partitionMaterial, 'Interior partition');
  addWall(walls, [0.18, 3.15, 1.65], [0, 1.58, 4.15], partitionMaterial, 'Interior partition');
  addWall(walls, [5.05, 3.15, 0.18], [-4.48, 1.58, 0], partitionMaterial, 'Interior partition');
  addWall(walls, [1.3, 3.15, 0.18], [0.65, 1.58, 0], partitionMaterial, 'Interior partition');
  addWall(walls, [2.05, 3.15, 0.18], [5.98, 1.58, 0], partitionMaterial, 'Interior partition');
  addWall(walls, [0.16, 3.15, 2.15], [3.1, 1.58, 3.88], partitionMaterial, 'Bathroom wall');
  addWall(walls, [3.1, 3.15, 0.16], [1.55, 1.58, 1.25], partitionMaterial, 'Bathroom wall');
  const skirting=mat(0xc3ac8e,0.82,0);
  box(13.9,0.14,0.07,0xc3ac8e,[0,0.14,-5.08],decor,{material:skirting});
  box(0.07,0.14,10.15,0xc3ac8e,[-6.9,0.14,0],decor,{material:skirting});
  box(0.07,0.14,10.15,0xc3ac8e,[6.9,0.14,0],decor,{material:skirting});
  box(0.07,0.14,2.4,0xc3ac8e,[0,0.14,-3.93],decor,{material:skirting});
  box(4.5,0.14,0.07,0xc3ac8e,[-4.48,0.14,0],decor,{material:skirting});
  box(1.9,0.14,0.07,0xc3ac8e,[5.95,0.14,0],decor,{material:skirting});

  // Rebuilt front facade aligns both windows and the entry door with their wall openings.
  const frontMat = wallMaterial;
  const frontWindowCenters = [-4.5, 4.5], frontWindowWidth = 1.5, frontDoorWidth = 1.35;
  const frontOpenings = [
    ...frontWindowCenters.map((center) => [center - frontWindowWidth / 2, center + frontWindowWidth / 2]),
    [-frontDoorWidth / 2, frontDoorWidth / 2],
  ].sort((a, b) => a[0] - b[0]);
  let facadeStart = -7.1;
  for (const [openingStart, openingEnd] of frontOpenings) {
    if (openingStart > facadeStart) {
      const width = openingStart - facadeStart;
      addWall(frontWall, [width, 2.6, 0.28], [(facadeStart + openingStart) / 2, 1.3, 5.25], frontMat, 'Front facade pier');
      box(width, 0.16, 0.08, sideSill, [(facadeStart + openingStart) / 2, 0.1, 5.42], frontWall);
    }
    facadeStart = openingEnd;
  }
  if (facadeStart < 7.1) {
    const width = 7.1 - facadeStart;
    addWall(frontWall, [width, 2.6, 0.28], [(facadeStart + 7.1) / 2, 1.3, 5.25], frontMat, 'Front facade pier');
    box(width, 0.16, 0.08, sideSill, [(facadeStart + 7.1) / 2, 0.1, 5.42], frontWall);
  }
  addWall(frontWall, [14.2, 0.75, 0.28], [0, 2.975, 5.25], frontMat, 'Front upper wall band');
  addWall(frontWall, [1.5, 1.4, 0.28], [-4.5, 0.7, 5.25], frontMat, 'Left front window sill');
  addWall(frontWall, [1.5, 1.4, 0.28], [4.5, 0.7, 5.25], frontMat, 'Right front window sill');
  addWall(frontWall, [frontDoorWidth, 0.15, 0.28], [0, 2.525, 5.25], frontMat, 'Entry door lintel');

  const frontTrim = mat(0xe9ddc9, 0.82);
  const frontGlass = new THREE.MeshStandardMaterial({
    color: 0x527b8b, roughness: 0.28, metalness: 0.12,
    emissive: 0x10232b, side: THREE.DoubleSide,
  });
  const frontGrill = mat(0x3d4b4c, 0.42, 0.58);
  for (const x of frontWindowCenters) {
    box(1.36, 1.12, 0.04, frontGlass, [x, 2, 5.415], frontWall);
    box(1.68, 0.1, 0.1, frontTrim, [x, 2.65, 5.43], frontWall);
    box(1.68, 0.1, 0.1, frontTrim, [x, 1.35, 5.43], frontWall);
    for (const offset of [-0.79, 0.79]) {
      box(0.1, 1.4, 0.1, frontTrim, [x + offset, 2, 5.43], frontWall);
    }
    for (let i = -2; i <= 2; i++) {
      box(0.035, 1.06, 0.04, 0x3d4b4c, [x + i * 0.23, 2, 5.47], frontWall, { material: frontGrill });
    }
    box(1.32, 0.035, 0.04, 0x3d4b4c, [x, 2, 5.47], frontWall, { material: frontGrill });
  }

  const door = new THREE.Group(); frontWall.add(door);
  const doorWood = new THREE.MeshStandardMaterial({
    map: createSurfaceTexture('#684a38', ['#96704f', '#4b342a'], 2, 3),
    roughness: 0.82,
  });
  box(0.08, 2.45, 0.12, frontTrim, [-0.72, 1.225, 5.43], door);
  box(0.08, 2.45, 0.12, frontTrim, [0.72, 1.225, 5.43], door);
  box(1.48, 0.1, 0.12, frontTrim, [0, 2.5, 5.43], door);
  box(1.22, 2.36, 0.1, 0xffffff, [0, 1.22, 5.43], door, { material: doorWood });
  box(0.88, 0.86, 0.035, 0x805d45, [0, 1.52, 5.5], door);
  box(0.88, 0.035, 0.035, 0xc0925e, [0, 2.16, 5.5], door, { metalness: 0.42 });
  box(0.88, 0.035, 0.035, 0xc0925e, [0, 0.88, 5.5], door, { metalness: 0.42 });
  cyl(0.045, 0.045, 0.19, 0xc79a61, [0.43, 1.17, 5.51], door, 12, { rotation: [Math.PI / 2, 0, 0], metalness: 0.55 });
  box(1.5, 0.07, 0.18, sideSill, [0, 0.045, 5.38], door);
  // Roof slab, parapet, and a ribbed rooftop water tank.
  box(14.6, 0.34, 10.95, 0x88877f, [0, 3.48, 0], roof);
  box(14.8, 0.32, 0.28, C.roof, [0, 3.78, -5.4], roof);
  box(14.8, 0.32, 0.28, C.roof, [0, 3.78, 5.4], roof);
  box(0.28, 0.32, 10.7, C.roof, [-7.35, 3.78, 0], roof); box(0.28, 0.32, 10.7, C.roof, [7.35, 3.78, 0], roof);
  box(2.3,0.26,2.1,0x858b85,[4.25,3.84,-2.65],roof,{roughness:0.88});
  for(const [x,z] of [[3.83,-3.07],[4.67,-3.07],[3.83,-2.23],[4.67,-2.23]])box(0.18,0.1,0.18,0x777e79,[x,4.02,z],roof,{roughness:0.86});
  const tankMaterial=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#426a75',['#72939a','#34545d'],3,5),roughness:0.38,metalness:0.04});
  const tankRibMaterial=new THREE.MeshStandardMaterial({color:0x86a2a7,roughness:0.34,metalness:0.08});
  const tankBody=new THREE.Mesh(new THREE.CylinderGeometry(0.7,0.82,1.35,48,3,false),tankMaterial);
  tankBody.position.set(4.25,4.675,-2.65);tankBody.castShadow=true;tankBody.receiveShadow=true;roof.add(tankBody);
  const tankRing=(radius,y,tube=0.026)=>{
    const ring=new THREE.Mesh(new THREE.TorusGeometry(radius,tube,10,64),tankRibMaterial);
    ring.rotation.x=Math.PI/2;ring.position.set(4.25,y,-2.65);ring.castShadow=true;roof.add(ring);
  };
  for(const [y,radius] of [[4.13,0.808],[4.36,0.787],[4.59,0.767],[4.82,0.746],[5.05,0.726],[5.28,0.706]])tankRing(radius,y);
  tankRing(0.7,5.35,0.038);
  const tankDome=new THREE.Mesh(new THREE.SphereGeometry(0.7,40,16,0,Math.PI*2,0,Math.PI/2),tankMaterial);
  tankDome.position.set(4.25,5.35,-2.65);tankDome.castShadow=true;tankDome.receiveShadow=true;roof.add(tankDome);
  cyl(0.24,0.26,0.08,0x42636a,[4.25,6.04,-2.65],roof,32,{material:tankRibMaterial});
  cyl(0.12,0.15,0.12,0x789095,[4.25,6.14,-2.65],roof,24,{roughness:0.42});
  const labelCanvas=document.createElement('canvas');labelCanvas.width=256;labelCanvas.height=96;
  const labelContext=labelCanvas.getContext('2d');
  labelContext.fillStyle='#dbe6df';labelContext.beginPath();labelContext.roundRect(4,4,248,88,18);labelContext.fill();
  labelContext.fillStyle='#29454a';labelContext.font='700 36px Arial, sans-serif';labelContext.textAlign='center';labelContext.textBaseline='middle';labelContext.fillText('WATER',128,48);
  const tankLabelTexture=new THREE.CanvasTexture(labelCanvas);tankLabelTexture.colorSpace=THREE.SRGBColorSpace;
  const tankLabel=new THREE.Mesh(new THREE.PlaneGeometry(0.48,0.18),new THREE.MeshBasicMaterial({map:tankLabelTexture,side:THREE.DoubleSide}));
  tankLabel.position.set(4.25,4.78,-1.825);roof.add(tankLabel);
  const ladderMaterial=mat(0xb7c1bc,0.38,0.5);
  for(const x of [4.03,4.47])barBetween([x,4.1,-1.88],[x,5.38,-1.88],0.018,0xb7c1bc,roof,0.5).material=ladderMaterial;
  for(let y=4.2;y<=5.2;y+=0.2)barBetween([4.03,y,-1.9],[4.47,y,-1.9],0.014,0xb7c1bc,roof,0.5).material=ladderMaterial;
  const pipeMaterial=mat(0x829b98,0.42,0.18);
  barBetween([4.9,4.15,-2.65],[5.35,4.15,-2.65],0.04,0x829b98,roof,0.18).material=pipeMaterial;
  barBetween([5.35,4.15,-2.65],[5.35,3.82,-2.65],0.04,0x829b98,roof,0.18).material=pipeMaterial;

  // Furniture is ordinary low-poly household furniture, distinct from the virtual device.
  createSofa(furniture, -3.8, -1.05, Math.PI);
  const rugTexture=createSurfaceTexture('#715550',['#c6a575','#516875','#98765d'],5,4);
  const rugMaterial=new THREE.MeshStandardMaterial({map:rugTexture,roughness:0.98});
  box(3.9,0.05,2.45,0xffffff,[-3.8,0.085,-2.2],furniture,{material:rugMaterial,castShadow:false});
  for(const z of [-3.425,-0.975])box(3.7,0.008,0.035,0xc3a777,[-3.8,0.114,z],furniture,{castShadow:false});
  for(const x of [-5.65,-1.95])box(0.035,0.008,2.3,0xc3a777,[x,0.114,-2.2],furniture,{castShadow:false});
  const coffeeWood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#805b3b',['#b08759','#543b2b'],4,3),roughness:0.78});
  box(1.7,0.1,0.88,0xffffff,[-3.8,0.5,-2.45],furniture,{material:coffeeWood});
  for(const [x,z] of [[-4.45,-2.78],[-3.15,-2.78],[-4.45,-2.12],[-3.15,-2.12]])box(0.12,0.39,0.12,0xffffff,[x,0.255,z],furniture,{material:coffeeWood});
  for(const z of [-2.78,-2.12])box(1.3,0.09,0.07,0xffffff,[-3.8,0.42,z],furniture,{material:coffeeWood});
  for(const x of [-4.45,-3.15])box(0.07,0.09,0.66,0xffffff,[x,0.42,-2.45],furniture,{material:coffeeWood});
  box(0.82,0.025,0.48,0xffffff,[-3.8,0.22,-2.45],furniture,{material:coffeeWood});
  cyl(0.08,0.08,0.12,0xe3d6c1,[-4.05,0.61,-2.5],furniture,20,{roughness:0.42});
  cyl(0.07,0.07,0.1,0xb58352,[-3.55,0.6,-2.32],furniture,20,{roughness:0.46});
  const consoleWood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#604533',['#8c694c','#483328'],3,2),roughness:0.82});
  box(2.4,0.62,0.55,0xffffff,[-3.8,0.37,-4.5],furniture,{material:consoleWood});
  box(2.46,0.08,0.59,0x9b7957,[-3.8,0.72,-4.5],furniture,{roughness:0.72});
  box(2.3,0.08,0.58,0x49382d,[-3.8,0.1,-4.5],furniture);
  for(const x of [-4.58,-3.8,-3.02]) {
    box(0.68,0.34,0.025,0x805b40,[x,0.42,-4.215],furniture,{material:consoleWood});
    box(0.16,0.025,0.025,0xc49a68,[x,0.48,-4.19],furniture,{metalness:0.45});
  }
  box(1.78,1.24,0.04,0x333b3d,[-3.8,1.43,-5.085],furniture,{roughness:0.48});
  box(1.6,1.1,0.14,0x11191b,[-3.8,1.43,-4.98],furniture,{roughness:0.34});
  box(1.43,0.93,0.018,0x1c2a2d,[-3.8,1.43,-4.895],furniture,{roughness:0.28});
  for(const x of [-4.35,-3.25])box(0.04,0.1,0.055,0x7f8985,[x,1.43,-5.05],furniture,{metalness:0.3});
  // Dining table + four chairs.
  const diningWood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#79593f',['#a37d55','#503a2c'],4,3),roughness:0.8});
  box(2.65,0.14,1.35,0xffffff,[3.7,0.83,-2.8],furniture,{material:diningWood});
  for(const x of [2.53,4.87])for(const z of [-3.32,-2.28])box(0.14,0.72,0.14,0xffffff,[x,0.42,z],furniture,{material:diningWood});
  for(const z of [-3.32,-2.28])box(2.3,0.16,0.08,0xffffff,[3.7,0.68,z],furniture,{material:diningWood});
  for(const x of [2.53,4.87])box(0.08,0.16,0.94,0xffffff,[x,0.68,-2.8],furniture,{material:diningWood});
  for(const x of [3.08,4.32]) {
    createDiningChair(furniture,x,-3.78,0);
    createDiningChair(furniture,x,-1.82,Math.PI);
  }
  for(const [x,z] of [[3.0,-3.08],[4.4,-3.08],[3.0,-2.52],[4.4,-2.52]]){
    cyl(0.18,0.18,0.026,0xe9e5d9,[x,0.914,z],furniture,32,{roughness:0.52});
    cyl(0.115,0.115,0.012,0xc3d1c9,[x,0.933,z],furniture,28,{roughness:0.62});
    cyl(0.055,0.055,0.12,0xb6c4bd,[x+0.12,0.96,z-0.08],furniture,20,{roughness:0.55});
  }
  createBed(furniture, -5.55, 2.38, Math.PI/2);
  // Wardrobe and bedroom side shelf.
  const wardrobeWood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#79573e',['#a07a54','#533b2d'],3,2),roughness:0.82});
  box(0.7,2.2,2.3,0xffffff,[-2.0,1.16,3.96],furniture,{material:wardrobeWood});
  for(const x of [-2.17,-1.83]){
    box(0.32,1.96,0.025,0x8d6949,[x,1.16,2.795],furniture,{material:wardrobeWood});
    box(0.025,0.2,0.035,0xd0ad79,[x+(x< -2?0.12:-0.12),1.18,2.77],furniture,{metalness:0.35});
  }
  box(0.76,0.08,2.36,0x5d4231,[-2.0,0.1,3.96],furniture,{material:wardrobeWood});
  // Compact kitchen counters, sink, upper cabinets, and refrigerator.
  const kitchenWood=new THREE.MeshStandardMaterial({map:createSurfaceTexture('#88684b',['#ad8966','#614630'],4,2),roughness:0.82});
  box(0.75,0.92,5.1,0xffffff,[6.5,0.52,-2.5],furniture,{material:kitchenWood});
  box(0.8,0.12,5.3,0xb7b8af,[6.5,1.02,-2.5],furniture,{metalness:0.1,roughness:0.42});
  box(0.58,0.12,4.9,0x6a4d37,[6.5,0.12,-2.5],furniture,{material:kitchenWood});
  for(const z of [-4.1,-3.1,-2.1,-1.1]){
    box(0.025,0.7,0.88,0x9c7959,[6.115,0.52,z],furniture,{material:kitchenWood});
    box(0.035,0.025,0.14,0xc6a06d,[6.09,0.58,z],furniture,{metalness:0.42});
  }
  for (const z of [-4.1, -3.1, -2.1, -1.1]) {
    cyl(0.18,0.18,0.035,0x343b3c,[6.5,1.0975,z],furniture,24,{metalness:0.35});
    cyl(0.11,0.11,0.04,0x8e9690,[6.5,1.135,z],furniture,20,{metalness:0.5});
    sphere(0.034,0x343b3c,[6.075,0.92,z],furniture,{metalness:0.32});
  }
  box(0.42,0.05,0.32,0x7d8c87,[6.35,1.105,-4.55],furniture,{metalness:0.55,roughness:0.28});
  box(0.31,0.018,0.22,0x43575a,[6.35,1.096,-4.55],furniture,{roughness:0.35,metalness:0.2});
  cyl(0.025,0.025,0.01,0xb7c1bc,[6.35,1.108,-4.55],furniture,16,{metalness:0.62});
  barBetween([6.35,1.13,-4.43],[6.35,1.38,-4.43],0.022,0x9da9a5,furniture,0.65);
  barBetween([6.35,1.38,-4.43],[6.35,1.38,-4.55],0.022,0x9da9a5,furniture,0.65);
  box(0.72,1.55,0.78,0xc8c8bf,[5.35,0.835,-4.3],furniture);
  box(0.74,0.08,0.8,0xeeeeea,[5.35,1.62,-4.3],furniture);
  box(0.035,1.42,0.68,0xe5e7e1,[4.96,0.835,-4.3],furniture,{roughness:0.48});
  box(0.035,0.62,0.055,0x929b98,[4.93,0.83,-4.3],furniture,{metalness:0.45,roughness:0.3});
  box(0.74,1.05,2.5,0xffffff,[6.52,2.3,-3.35],furniture,{material:kitchenWood});
  box(0.78,0.08,2.58,0xd9d1c1,[6.52,2.87,-3.35],furniture,{roughness:0.72});
  for(const z of [-4.0,-2.7]){
    box(0.025,0.84,1.13,0xa27d58,[6.14,2.3,z],furniture,{material:kitchenWood});
    box(0.04,0.18,0.04,0xc6a06d,[6.11,2.3,z+0.38],furniture,{metalness:0.42});
  }
  for(const z of [-4.45,-3.25,-2.05,-0.85]){
    box(0.035,0.76,1.12,0x9c7959,[6.71,0.52,z],furniture);
    box(0.04,0.12,0.04,0xd0b27a,[6.75,0.52,z],furniture,{metalness:0.5});
  }
  box(0.46,0.04,0.58,0x343b3c,[6.28,1.105,-0.25],furniture,{roughness:0.3,metalness:0.25});
  box(0.34,0.012,0.43,0x72878a,[6.28,1.13,-0.25],furniture,{roughness:0.22,metalness:0.4});
  barBetween([6.43,1.15,-0.02],[6.43,1.42,-0.02],0.025,0x9da9a5,furniture,0.65);
  barBetween([6.43,1.42,-0.02],[6.28,1.46,-0.02],0.025,0x9da9a5,furniture,0.65);
  box(0.88,0.7,0.72,0xffffff,[4.0,0.41,-4.0],furniture,{material:kitchenWood});
  box(1.05,0.1,0.9,0xe3e0d7,[4.0,0.81,-4.0],furniture,{roughness:0.54});
  for(const y of [0.29,0.53]){
    for(const z of [-4.18,-3.82])box(0.025,0.19,0.32,0x9c7959,[3.55,y,z],furniture,{material:kitchenWood});
    sphere(0.025,0xc39c68,[3.52,y,-4.0],furniture,{metalness:0.5});
  }
  box(0.48,0.035,0.28,0x9a7957,[4.0,0.8775,-4.0],furniture,{material:kitchenWood});
  // Bathroom fixtures remain clearly recognizable without any plumbing diagram.
  cyl(0.24,0.29,0.26,0xe0dfd8,[1.48,0.19,4.0],furniture,20);
  cyl(0.48,0.53,0.15,0xe6e5dd,[1.48,0.38,4.0],furniture,24);
  const toiletSeat=new THREE.Mesh(new THREE.TorusGeometry(0.39,0.035,8,32),mat(0xf4f3ec,0.58,0));
  toiletSeat.rotation.x=Math.PI/2;toiletSeat.position.set(1.48,0.49,4.0);furniture.add(toiletSeat);
  box(0.62,0.85,0.63,0xe4e5de,[1.48,0.78,4.78],furniture);
  box(0.66,0.08,0.67,0xf1f0e9,[1.48,1.245,4.78],furniture);
  box(0.22,0.1,0.025,0x929b98,[1.48,1.08,4.47],furniture,{roughness:0.4,metalness:0.28});
  for(const x of [1.43,1.53])cyl(0.024,0.024,0.012,0xd3dbd6,[x,1.08,4.452],furniture,16,{rotation:[Math.PI/2,0,0],metalness:0.45});
  box(0.9,0.38,0.55,0xe1dfd7,[2.4,0.55,1.85],furniture);
  box(0.82,0.3,0.48,0xffffff,[2.4,0.21,1.85],furniture,{material:kitchenWood});
  box(0.82,0.08,0.025,0x6a4d37,[2.4,0.1,2.095],furniture,{material:kitchenWood});
  for(const x of [2.19,2.61]){
    box(0.34,0.2,0.025,0xc4bfb3,[x,0.21,2.095],furniture);
    box(0.12,0.025,0.025,0x9a8b76,[x,0.22,2.115],furniture,{metalness:0.3});
  }
  box(0.96,0.06,0.62,0xf0eee7,[2.4,0.75,1.85],furniture,{roughness:0.65});
  box(0.5,0.18,0.4,0xb9c6c5,[2.4,0.87,1.85],furniture,{roughness:0.42,metalness:0.08});
  box(0.32,0.02,0.22,0x5c777b,[2.4,0.84,1.85],furniture,{roughness:0.3});
  cyl(0.025,0.025,0.01,0xb7c1bc,[2.4,0.855,1.85],furniture,16,{metalness:0.62});
  barBetween([2.4,0.78,1.62],[2.4,1.14,1.62],0.022,0x9da9a5,furniture,0.65);
  barBetween([2.4,1.14,1.62],[2.4,1.1,1.79],0.022,0x9da9a5,furniture,0.65);
  const ceilingLights = new THREE.Group(); house.add(ceilingLights);
  for (const [x, z] of [[-4.1, -2.5], [3.7, -2.6], [-3.8, 2.6], [4.6, 2.8]]) {
    const diffuser = new THREE.MeshStandardMaterial({ color: 0xffdfa8, emissive: 0xffb95c, emissiveIntensity: 1.8, roughness: 0.3 });
    cyl(0.22, 0.28, 0.09, 0xffdfa8, [x, 3.08, z], ceilingLights, 20, { material: diffuser });
    const lamp = new THREE.PointLight(0xffc77d, 5.5, 8.5, 2);
    lamp.position.set(x, 2.9, z); ceilingLights.add(lamp);
  }
  for (const x of [-5.45, -1.8, 1.75, 5.3]) {
    box(0.03, 0.18, 0.03, 0xd5c4a6, [x, 0.36, 1.1], decor);
  }
  // Room labels and basic decor.
  const roomLabels = [['LIVING ROOM',-3.7,-3.7],['KITCHEN',3.8,-4.2],['BEDROOM',-3.7,4.2],['BATHROOM',1.5,3.6],['ENTRY / OPEN AREA',5.0,3.4]];
  roomLabels.forEach(([name,x,z]) => { const sprite=labelSprite(name,0.55,'#f6eddc'); sprite.position.set(x,3.13,z); decor.add(sprite); });
  box(0.8, 0.04, 0.12, 0x342e2b, [0, 2.45, -5.06], decor); cyl(0.055,0.055,0.3,0xd9bf8d,[0,2.27,-5.04],decor,8);
  plants.push(createPlant(environment, -8.2, 5.4, 1.18, 'lobed', 0), createPlant(environment, 8.2, 5.4, 1.15, 'fern', 1), createPlant(environment, -8.2, -4.1, 0.9, 'upright', 2));
  for (let i = -2; i <= 2; i++) cyl(0.075,0.075,0.42,0x5d5d58,[i*0.5,0.15,6.15],environment,8);

  // Device is shown near a marked concept location; no electrical joint geometry or wire path is drawn.
  const wallDevice = makeDevice(); wallDevice.group.scale.setScalar(0.18); wallDevice.group.position.set(6.72, 1.83, 4.18); wallDevice.group.rotation.y=-Math.PI/2;
  house.add(wallDevice.group);
  const mountPlateMaterial = mat(0xe4e5df, 0.82, 0.02);
  const mountRailMaterial = mat(0x87938e, 0.62, 0.2);
  box(0.045, 0.52, 0.66, 0xe4e5df, [6.94, 1.83, 4.18], decor, { material: mountPlateMaterial });
  box(0.045, 0.58, 0.52, 0xe4e5df, [6.94, 1.83, 3.68], decor, { material: mountPlateMaterial });
  for (const y of [1.7, 1.96]) for (const z of [4.02, 4.34]) {
    barBetween([6.826, y, z], [6.917, y, z], 0.014, 0x87938e, decor, 0.2);
  }
  for (const y of [1.64, 2.02]) for (const z of [3.51, 3.85]) {
    barBetween([6.77, y, z], [6.917, y, z], 0.014, 0x87938e, decor, 0.2);
  }
  const markerPosition = [6.65, 1.75, 3.68];
  const markerMaterial = new THREE.MeshStandardMaterial({ color:C.teal, emissive:C.teal, emissiveIntensity:0.35, roughness:0.6 });
  sphere(0.04, C.teal, markerPosition, decor, { material: markerMaterial });
  const markerGlow = new THREE.Sprite(new THREE.SpriteMaterial({map:createGlowTexture(),color:C.teal,transparent:true,opacity:0.12,blending:THREE.AdditiveBlending,depthWrite:false}));
  markerGlow.position.set(...markerPosition); markerGlow.scale.set(0.25,0.25,1); decor.add(markerGlow);
  const markerRingMaterial = new THREE.MeshBasicMaterial({color:C.teal,transparent:true,opacity:0.46});
  const markerRing = new THREE.Mesh(new THREE.TorusGeometry(0.1,0.012,8,36),markerRingMaterial);
  markerRing.position.set(...markerPosition); markerRing.rotation.y=-Math.PI/2; decor.add(markerRing);
  const markerLight = new THREE.PointLight(C.teal,0.18,0.75,2); markerLight.position.set(...markerPosition); decor.add(markerLight);
  const jointTag = labelSprite('VIRTUAL SWITCHBOARD SENSORS',0.3,'#f3f5ef'); jointTag.position.set(6.58,2.2,3.68); jointTag.rotation.y=-Math.PI/2; decor.add(jointTag);
  const sig = new THREE.Group();
  const dataTag = labelSprite('VIRTUAL DATA FLOW ONLY',0.55,'#bdf4dc'); dataTag.position.set(-0.25,4.25,0); sig.add(dataTag);
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), new THREE.MeshBasicMaterial({ color: C.teal, wireframe: true })); core.position.set(-0.25,3.7,0); sig.add(core);
  const coreLight = new THREE.PointLight(0x42ebcd,2.8,7,2); coreLight.position.copy(core.position); sig.add(coreLight);
  const flowPaths = [], signalBursts = [];
  for (const p of [[-4.1,1.5,-2.7],[4.2,1.4,-2.8],[-4.3,1.4,2.7],[2.2,1.4,3.5]]) {
    const start=new THREE.Vector3(...p), end=new THREE.Vector3(-0.25,3.68,0);
    const g = new THREE.BufferGeometry().setFromPoints([start,end]);
    const l = new THREE.Line(g,new THREE.LineDashedMaterial({color:C.cyan,dashSize:0.16,gapSize:0.13,transparent:true,opacity:0.8})); l.computeLineDistances(); sig.add(l);
    flowPaths.push({start,end});
    const particle = new THREE.Mesh(new THREE.SphereGeometry(0.07,12,8),new THREE.MeshBasicMaterial({color:0xbaffef}));
    particle.material.toneMapped=false; sig.add(particle); signalBursts.push({mesh:particle,offset:signalBursts.length*0.23});
  }
  house.add(sig);

  const frontMats = [];
  frontWall.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); frontMats.push(o.material); } });
  const originalMaterialState = new Map(frontMats.map((m)=>[m,{transparent:m.transparent,opacity:m.opacity,depthWrite:m.depthWrite}]));
  let isCutaway = true, showWalls = true, showRoof = true, transparent = false;
  const setVisibility = () => {
    walls.visible = showWalls; frontWall.visible = showWalls && !isCutaway; roof.visible = showRoof;
    for (const m of wallMeshes.map((o) => o.material)) {
      if (!m) continue;
      m.transparent = transparent; m.opacity = transparent ? 0.28 : 1; m.depthWrite = !transparent;
      m.needsUpdate = true;
    }
    for(const m of frontMats){
      const base=originalMaterialState.get(m);
      m.transparent=transparent||base.transparent; m.opacity=transparent?Math.min(base.opacity,0.28):base.opacity;
      m.depthWrite=transparent?false:base.depthWrite; m.needsUpdate=true;
    }
  };
  return {
    group: house, device: wallDevice,
    update(data,time){
      plants.forEach(plant=>plant.update(time));
      const severity=data.alertLabel?.includes('SIMULATED ALERT')?2:data.alertLabel?.includes('PERSISTENCE')?1:0;
      const color=severity===2?C.red:severity===1?C.amber:C.teal;
      markerMaterial.color.setHex(color); markerMaterial.emissive.setHex(color);
      markerRingMaterial.color.setHex(color); markerGlow.material.color.setHex(color); markerLight.color.setHex(color);
      markerMaterial.emissiveIntensity=1.1+severity*0.55;
      markerLight.intensity=0.12+severity*0.14;
      const pulse=0.88+0.12*Math.sin(time*0.004);
      markerGlow.scale.setScalar(0.3*pulse*(1+severity*0.12));
      markerRing.scale.setScalar(0.82+0.26*(0.5+0.5*Math.sin(time*0.003)));
      markerRingMaterial.opacity=0.42+0.38*(0.5+0.5*Math.sin(time*0.003));
      core.rotation.y=time*0.00055; core.rotation.x=time*0.0003;
      signalBursts.forEach((burst,i)=>{
        const path=flowPaths[i],progress=(time*0.00013+burst.offset)%1;
        burst.mesh.position.lerpVectors(path.start,path.end,progress);
      });
    },
    setOptions({ cutaway = isCutaway, wallsVisible = showWalls, roofVisible = showRoof, transparentWalls = transparent } = {}) {
      isCutaway=cutaway; showWalls=wallsVisible; showRoof=roofVisible; transparent=transparentWalls; setVisibility();
    },
    setCutaway(value) { isCutaway=value; setVisibility(); },
  };
}

function createProject() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(4.7,5.15,0.34,36),mat(0x334652,0.5,0.18)); base.position.y=-2.2; g.add(base);
  const disc = new THREE.Mesh(new THREE.TorusGeometry(4.75,0.045,10,96),new THREE.MeshBasicMaterial({color:C.cyan,transparent:true,opacity:0.8})); disc.rotation.x=Math.PI/2; disc.position.y=-2.0; g.add(disc);
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(5.18,0.018,6,120),new THREE.MeshBasicMaterial({color:0x78baff,transparent:true,opacity:0.42}));
  outerRing.rotation.x=Math.PI/2; outerRing.position.y=-2.02; g.add(outerRing);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({map:createGlowTexture(),color:0x45dafa,transparent:true,opacity:0.2,blending:THREE.AdditiveBlending,depthWrite:false}));
  halo.position.set(0,-2.0,0); halo.scale.set(8,8,1); halo.renderOrder=-1; g.add(halo);
  const device=makeDevice(); device.group.scale.setScalar(0.65); device.group.position.set(0,0.05,0); g.add(device.group);
  const labels=['01 · Spatial environment','02 · Topology context','03 · Virtual sensors','04 · Environment correction','05 · Thermal model','06 · Rolling baseline','07 · Temperature residual','08 · Z-score statistics','09 · Alert decision','10 · Dashboard response','11 · Research evidence'];
  const layers=new THREE.Group(), orbiters=[];
  labels.forEach((name,i)=>{
    const a=(i/labels.length)*Math.PI*2-Math.PI/2, r=5.2, x=Math.cos(a)*r, z=Math.sin(a)*r, y=-0.9+(i%3)*1.05;
    const color=i<4?C.cyan:i<8?C.teal:C.amber;
    const node=new THREE.Mesh(new THREE.SphereGeometry(0.19,20,14),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:0.72,roughness:0.25,metalness:0.18})); node.position.set(x,y,z); node.castShadow=true; layers.add(node);
    const nodeRing=new THREE.Mesh(new THREE.TorusGeometry(0.31,0.018,8,36),new THREE.MeshBasicMaterial({color,transparent:true,opacity:0.75}));
    nodeRing.position.set(x,y,z); nodeRing.rotation.x=Math.PI/2; layers.add(nodeRing);
    const sparkle=new THREE.Mesh(new THREE.SphereGeometry(0.055,12,8),new THREE.MeshBasicMaterial({color:0xffffff}));
    layers.add(sparkle); orbiters.push({mesh:sparkle,angle:a,radius:r,height:y,speed:i%2?0.34:-0.24});
    const tag=labelSprite(name,0.52); tag.position.set(x*1.15,y+0.18,z*1.15); layers.add(tag);
    const geo=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0),new THREE.Vector3(x*0.86,y,z*0.86)]);
    layers.add(new THREE.Line(geo,new THREE.LineBasicMaterial({color,transparent:true,opacity:0.5})));
  });
  const orbitRing=new THREE.Mesh(new THREE.TorusGeometry(3.75,0.012,6,100),new THREE.MeshBasicMaterial({color:0x6ad8e9,transparent:true,opacity:0.52}));
  orbitRing.position.y=0.15; orbitRing.rotation.set(0.38,0,0.24); layers.add(orbitRing);
  const coreLight=new THREE.PointLight(0x35d7d2,5,8,2); coreLight.position.set(0,1.5,0); g.add(coreLight);
  g.add(layers);
  return {
    group:g,device,
    update(time){
      const t=time*0.001;
      orbiters.forEach((o,i)=>{
        const angle=o.angle+t*o.speed;
        o.mesh.position.set(Math.cos(angle)*o.radius,o.height+Math.sin(t*1.7+i)*0.12,Math.sin(angle)*o.radius);
      });
      halo.material.opacity=0.38+Math.sin(t*1.8)*0.08;
      orbitRing.rotation.y=t*0.12;
    },
  };
}

export function createScene(container) {
  const scene=new THREE.Scene(); scene.background=new THREE.Color(C.sky); scene.fog=new THREE.Fog(0x8c9cae,58,150);
  const sky=createSkyDome(); scene.add(sky);
  const camera=new THREE.PerspectiveCamera(42,1,0.1,220);
  let renderer;
  try { renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance',alpha:false}); }
  catch {
    container.innerHTML='<div class="webgl-fallback"><strong>3D view is unavailable on this browser or graphics driver.</strong><p>The six-hour software dashboard, scenarios, graphs and research panels remain available. Try an updated Chrome browser with WebGL 2 enabled to view the interactive house.</p></div>';
    return {setMode(){},showDevice(){},setDeviceView(){},setDeviceSensor(){},selectDeviceComponent(){},restoreMode(){},updateDevice(){},setViewOptions(){},setCutaway(){},setCamera(){},focusRoom(){},focusExterior(){},focusDeviceInstallation(){},dispose(){}};
  }
  const devicePixelRatio=Math.min(Math.max(window.devicePixelRatio||1,1.5),2);
  renderer.setPixelRatio(devicePixelRatio); renderer.setSize(container.clientWidth,container.clientHeight,false);
  renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1;
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const composer=new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene,camera));
  const bloom=new UnrealBloomPass(new THREE.Vector2(container.clientWidth,container.clientHeight),0.28,0.34,0.9);
  composer.addPass(bloom); composer.addPass(new OutputPass());
  const setRenderScale=(scale)=>{const ratio=Math.max(0.68,Math.min(devicePixelRatio,scale));renderer.setPixelRatio(ratio);composer.setPixelRatio(ratio);};
  composer.setPixelRatio(devicePixelRatio);
  renderer.domElement.setAttribute('aria-hidden','true'); container.appendChild(renderer.domElement);
  const orbit=new OrbitControls(camera,renderer.domElement); orbit.enableDamping=true; orbit.dampingFactor=0.075; orbit.minDistance=4; orbit.maxDistance=42; orbit.maxPolarAngle=Math.PI/2.02;
  const firstPerson=new PointerLockControls(camera,renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xf5f2e9,0x46534c,1.1));
  const sun=new THREE.DirectionalLight(0xffd7a1,2.25); sun.position.set(-14,22,12); sun.castShadow=true;
  const shadowResolution=Math.min(4096,renderer.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(shadowResolution,shadowResolution); sun.shadow.camera.left=-23; sun.shadow.camera.right=23; sun.shadow.camera.top=23; sun.shadow.camera.bottom=-23;
  sun.shadow.camera.near=0.5; sun.shadow.camera.far=90; sun.shadow.bias=-0.00018; sun.shadow.normalBias=0.025; sun.shadow.radius=4;
  scene.add(sun);
  const fill=new THREE.DirectionalLight(0xd8d8d1,0.42); fill.position.set(12,10,-16); scene.add(fill);
  const rim=new THREE.DirectionalLight(0xe6dfd0,0.2); rim.position.set(3,8,14); scene.add(rim);
  const sunGlow=new THREE.Sprite(new THREE.SpriteMaterial({map:createGlowTexture(),color:0xffc984,transparent:true,opacity:0.72,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
  sunGlow.position.copy(sun.position).normalize().multiplyScalar(82); sunGlow.scale.set(18,18,1); sunGlow.renderOrder=-2; scene.add(sunGlow);
  const grid=new THREE.GridHelper(50,50,0x8eafbe,0x82929a); grid.position.y=-0.53; grid.material.transparent=true; grid.material.opacity=0.1; grid.material.depthWrite=false; scene.add(grid);
  const project=createProject(); const home=createHouse(); const deviceSolo=makeDevice(); deviceSolo.group.scale.setScalar(0.72); deviceSolo.group.position.set(0,0.3,0); scene.add(project.group,home.group,deviceSolo.group);
  let sceneData={risk:0,alertLabel:'VIRTUAL NORMAL'};
  let mode='project', subject='project', previousSubject='project', deviceView='closed', cameraMode='orbit';
  project.group.visible=true; home.group.visible=false; deviceSolo.group.visible=false;
  orbit.target.set(0,0,0); camera.position.set(11.5,7.3,14.4); orbit.update();
  const keys=new Set();
  const onKeyDown=(e)=>{if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) keys.add(e.code);};
  const onKeyUp=(e)=>keys.delete(e.code);
  window.addEventListener('keydown',onKeyDown); window.addEventListener('keyup',onKeyUp);
  const onCanvasClick=()=>{if(cameraMode==='first'&&mode==='house'&&!firstPerson.isLocked) firstPerson.lock();}; renderer.domElement.addEventListener('click',onCanvasClick);
  let cameraTween=null;
  const moveCamera=(position,target,duration=650)=>{cameraTween={fromP:camera.position.clone(),toP:v3(position),fromT:orbit.target.clone(),toT:v3(target),start:performance.now(),duration};};
  function showSubject(next) {
    subject=next; project.group.visible=next==='project'; home.group.visible=next==='house'; deviceSolo.group.visible=next==='device';
    if(next==='project') { orbit.enabled=true; firstPerson.unlock(); camera.position.set(11.5,7.3,14.4); orbit.target.set(0,0,0); }
    else if(next==='house') { firstPerson.unlock(); orbit.enabled=cameraMode==='orbit'; camera.position.set(16,10.5,19); orbit.target.set(0,1.2,0); }
    else if (deviceView === 'exploded') { firstPerson.unlock(); orbit.enabled=true; camera.position.set(2.6,4.4,7.2); orbit.target.set(-1.1,0.8,0); }
    else { firstPerson.unlock(); orbit.enabled=true; camera.position.set(1.8,3.8,6.1); orbit.target.set(-1.1,0.35,0); }
    orbit.update();
  }
  let last=0,lastRender=0,frames=0,slowWindows=0,adaptiveScale=devicePixelRatio;
  function render(now) {
    requestAnimationFrame(render);
    if(now-lastRender<16)return;
    lastRender=now;
    if(cameraTween&&cameraMode==='orbit') {
      const u=THREE.MathUtils.clamp((now-cameraTween.start)/cameraTween.duration,0,1),s=u*u*(3-2*u);
      camera.position.lerpVectors(cameraTween.fromP,cameraTween.toP,s); orbit.target.lerpVectors(cameraTween.fromT,cameraTween.toT,s);
      if(u>=1)cameraTween=null;
    }
    if(mode==='project'&&subject==='project') { project.group.rotation.y=Math.sin(now*0.00013)*0.11; project.update(now); }
    if(mode==='house'&&subject==='house') home.update(sceneData,now);
    project.device.animate(now); home.device.animate(now); deviceSolo.animate(now);
    if(cameraMode==='first'&&mode==='house'&&subject==='house'&&firstPerson.isLocked) {
      const speed=0.055;
      if(keys.has('KeyW')||keys.has('ArrowUp')) firstPerson.moveForward(speed);
      if(keys.has('KeyS')||keys.has('ArrowDown')) firstPerson.moveForward(-speed);
      if(keys.has('KeyA')||keys.has('ArrowLeft')) firstPerson.moveRight(-speed);
      if(keys.has('KeyD')||keys.has('ArrowRight')) firstPerson.moveRight(speed);
      const p=camera.position; p.x=THREE.MathUtils.clamp(p.x,-6.55,6.55); p.z=THREE.MathUtils.clamp(p.z,-4.85,4.85); p.y=1.62;
    }
    sky.position.copy(camera.position);
    if(cameraMode!=='first'||mode!=='house'||subject!=='house') orbit.update(); composer.render(); frames++;
    if(now-last>4000) {
      const fps=frames*1000/(now-last); frames=0; last=now;
      if(fps<22&&adaptiveScale>0.68) { slowWindows++; if(slowWindows>=2) { adaptiveScale=Math.max(0.68,adaptiveScale-0.12); setRenderScale(adaptiveScale); slowWindows=0; } }
      else if(fps>46&&adaptiveScale<devicePixelRatio) { adaptiveScale=Math.min(devicePixelRatio,adaptiveScale+0.06); setRenderScale(adaptiveScale); }
    }
  }
  requestAnimationFrame(render);
  const observer=new ResizeObserver(()=>{const w=Math.max(container.clientWidth,1),h=Math.max(container.clientHeight,1); camera.aspect=w/h; camera.updateProjectionMatrix(); renderer.setSize(w,h,false); composer.setSize(w,h);}); observer.observe(container);
  const rooms={
    overview:{target:[0,1.0,0],camera:[16,10.5,19]},
    living:{target:[-3.8,0.95,-2.45],camera:[-1.0,4.0,-0.4]},
    bedroom:{target:[-3.8,0.95,2.1],camera:[-1.0,4.0,0.7]},
    kitchen:{target:[5.9,0.95,-2.65],camera:[3.7,4.8,0.2]},
    bathroom:{target:[1.8,0.95,3.1],camera:[2.2,3.3,5.3]},
    entry:{target:[5.0,1.0,3.0],camera:[5.6,6.2,4.4]},
  };
  return {
    renderer,
    setMode(next){
      mode=next; previousSubject=next; cameraMode='orbit'; orbit.enabled=true;
      showSubject(next);
      if(next==='house') home.setOptions({cutaway:false,wallsVisible:true,roofVisible:true,transparentWalls:false});
    },
    showDevice(view=deviceView){previousSubject=mode;deviceView=view;deviceSolo.setView(view);cameraMode='orbit';showSubject('device');},
    setDeviceView(view){deviceView=view;deviceSolo.setView(view);project.device.setView(view);home.device.setView(view);},
    setDeviceSensor(variant){project.device.setSensorVariant(variant);home.device.setSensorVariant(variant);deviceSolo.setSensorVariant(variant);},
    selectDeviceComponent(id){project.device.selectComponent(id);home.device.selectComponent(id);deviceSolo.selectComponent(id);},
    restoreMode(){showSubject(previousSubject);},
    updateDevice(data){sceneData=data;project.device.update(data);home.device.update(data);deviceSolo.update(data);},
    setViewOptions(options){home.setOptions(options);},
    setCutaway(value){home.setCutaway(value);},
    setCamera(next){
      cameraMode=next;
      if(next==='first'&&mode==='house') {
        cameraTween=null; orbit.enabled=false; camera.position.set(-5.5,1.62,-0.8); camera.rotation.set(0,-0.9,0);
      } else { firstPerson.unlock(); orbit.enabled=true; }
    },
    focusRoom(name){
      mode='house'; if(subject!=='house')showSubject('house');
      home.setOptions({cutaway:true,wallsVisible:true,roofVisible:false,transparentWalls:false}); cameraMode='orbit'; orbit.enabled=true;
      const view=rooms[name]||rooms.overview; moveCamera(view.camera,view.target); 
    },
    focusExterior(){
      mode='house'; if(subject!=='house')showSubject('house'); cameraMode='orbit'; orbit.enabled=true;
      home.setOptions({cutaway:false,wallsVisible:true,roofVisible:true,transparentWalls:false});
      moveCamera([18,14,20],[0,1.4,0],800);
    },
    focusDeviceInstallation(){
      mode='house'; cameraMode='orbit'; orbit.enabled=true; firstPerson.unlock();
      if(subject!=='house')showSubject('house');
      home.setOptions({cutaway:true,wallsVisible:true,roofVisible:false,transparentWalls:false});
      moveCamera([4.1,3.2,4.25],[6.55,1.85,3.93],850);
    },
    dispose(){observer.disconnect();orbit.dispose();firstPerson.unlock();renderer.domElement.removeEventListener('click',onCanvasClick);window.removeEventListener('keydown',onKeyDown);window.removeEventListener('keyup',onKeyUp);composer.dispose();renderer.dispose();},
  };
}
