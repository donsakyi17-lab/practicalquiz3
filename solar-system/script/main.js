// ─── Solar System 3D Interactive Simulation ───────────────────────────────
// Uses Canvas 2D with perspective projection for a convincing 3D look.
// All textures are procedurally generated so no external files are needed.

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

// ── Resize ─────────────────────────────────────────────────────────────────
function resize() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
}
resize();
window.addEventListener('resize', resize);

// ── State ──────────────────────────────────────────────────────────────────
let paused      = false;
let speedMult   = 1;
let showOrbits  = true;
let viewAngleX  = 0.35;      // tilt from top (radians). 0 = top view
let targetViewX = 0.35;
let viewAngleY  = 0;
let dragging    = false;
let lastMouse   = {x:0, y:0};
let time        = 0;

// ── Planet Data ────────────────────────────────────────────────────────────
// orbitRadius: AU-ish units  |  size: px at 1 zoom
// speed: full revolution per unit-time  |  tilt: axial inclination visual
const SUN_RADIUS = 55;
const SCALE      = 1;          // global zoom – adjusted dynamically

const planets = [
  { name:'Mercury', orbitRadius:90,  size:5,  speed:4.15,  colors:['#b5b5b5','#888','#999','#aaa'],       ringless:true  },
  { name:'Venus',   orbitRadius:145, size:9,  speed:1.62,  colors:['#e8cfa0','#d4a96a','#c9945a','#e0c090'], ringless:true },
  { name:'Earth',   orbitRadius:205, size:10, speed:1.00,  colors:['#1a6eb5','#2d9e3a','#1a6eb5','#e8e8e8'], ringless:true, hasMoon:true },
  { name:'Mars',    orbitRadius:270, size:7,  speed:0.531, colors:['#c1440e','#9c3010','#c1440e','#b03a0c'], ringless:true },
  { name:'Jupiter', orbitRadius:370, size:26, speed:0.084, colors:['#c88b3a','#e8c98a','#b8723a','#f0d8a0','#c07030'] },
  { name:'Saturn',  orbitRadius:480, size:21, speed:0.034, colors:['#e4d191','#c8b86a','#d8c878','#f0e4a0'], hasRing:true },
  { name:'Uranus',  orbitRadius:570, size:16, speed:0.012, colors:['#7de8e8','#5dd0d0','#6de0e0','#90f0f0'] },
  { name:'Neptune', orbitRadius:650, size:15, speed:0.006, colors:['#3f54ba','#2a3d9c','#4a60cc','#5070d8'] },
];

// Moon for Earth
const MOON = { orbitRadius:22, size:3, speed:13.37, angle:0 };

// ── Procedural textures ───────────────────────────────────────────────────
// Pre-render each planet into an offscreen canvas for fast drawing
function buildTexture(p) {
  const D   = Math.ceil(p.size * 4);   // texture diameter
  const oc  = document.createElement('canvas');
  oc.width  = D * 2;
  oc.height = D * 2;
  const c2  = oc.getContext('2d');
  const cx  = D, cy = D, r = D;

  // Base sphere gradient
  const grad = c2.createRadialGradient(cx - r*0.3, cy - r*0.3, r*0.05, cx, cy, r);
  grad.addColorStop(0, lighten(p.colors[0], 50));
  grad.addColorStop(0.45, p.colors[0]);
  grad.addColorStop(0.85, p.colors[p.colors.length-1]);
  grad.addColorStop(1, darken(p.colors[p.colors.length-1], 60));
  c2.beginPath();
  c2.arc(cx, cy, r, 0, Math.PI*2);
  c2.fillStyle = grad;
  c2.fill();

  // Band stripes for gas giants / surface variation
  if (p.colors.length >= 3) {
    const bands = p.name === 'Jupiter' ? 8 : p.name === 'Saturn' ? 6 : p.name === 'Uranus' || p.name === 'Neptune' ? 3 : 4;
    for (let b = 0; b < bands; b++) {
      const yb = cy - r + (b / bands) * r * 2;
      const hw = Math.sqrt(Math.max(0, r*r - (yb - cy)*(yb - cy)));
      const col = p.colors[b % p.colors.length];
      c2.save();
      c2.beginPath();
      c2.rect(cx - hw, yb, hw * 2, r * 2 / bands);
      c2.clip();
      c2.globalAlpha = 0.32;
      c2.fillStyle = col;
      c2.fillRect(cx - hw, yb, hw * 2, r * 2 / bands);
      c2.restore();
    }
  }

  // Earth: landmass blobs
  if (p.name === 'Earth') {
    c2.save();
    c2.beginPath();
    c2.arc(cx, cy, r, 0, Math.PI*2);
    c2.clip();
    const blobs = [[0.2,0.3],[0.6,0.2],[0.7,0.6],[0.3,0.7],[0.5,0.45],[-0.1,0.5],[0.8,0.35]];
    blobs.forEach(([bx,by]) => {
      const g2 = c2.createRadialGradient(cx + bx*r, cy + by*r, 0, cx + bx*r, cy + by*r, r*0.28);
      g2.addColorStop(0, 'rgba(34,139,34,0.9)');
      g2.addColorStop(1, 'rgba(34,139,34,0)');
      c2.fillStyle = g2;
      c2.fillRect(cx - r, cy - r, r*2, r*2);
    });
    c2.restore();
  }

  // Saturn ring texture
  if (p.hasRing) {
    p._ringCanvas = buildRingTexture(p);
  }

  p._tex = oc;
}

function buildRingTexture(p) {
  const oc = document.createElement('canvas');
  const W = 300, H = 300;
  oc.width = W; oc.height = H;
  const c2 = oc.getContext('2d');
  const cx = W/2, cy = H/2;
  const innerR = p.size * 1.35, outerR = p.size * 2.4;
  // Draw ring bands
  const ringColors = ['rgba(210,195,130,0.5)','rgba(180,165,100,0.35)','rgba(230,215,150,0.45)','rgba(160,145,90,0.3)'];
  for (let i = 0; i < 8; i++) {
    const t1 = i/8, t2 = (i+1)/8;
    const r1 = innerR + (outerR - innerR)*t1;
    const r2 = innerR + (outerR - innerR)*t2;
    c2.beginPath();
    c2.arc(cx, cy, r2, 0, Math.PI*2);
    c2.arc(cx, cy, r1, Math.PI*2, 0, true);
    c2.closePath();
    c2.fillStyle = ringColors[i % ringColors.length];
    c2.fill();
  }
  return oc;
}

function lighten(hex, amt) {
  const [r,g,b] = hexToRgb(hex);
  return `rgb(${Math.min(255,r+amt)},${Math.min(255,g+amt)},${Math.min(255,b+amt)})`;
}
function darken(hex, amt) {
  const [r,g,b] = hexToRgb(hex);
  return `rgb(${Math.max(0,r-amt)},${Math.max(0,g-amt)},${Math.max(0,b-amt)})`;
}
function hexToRgb(hex) {
  if (hex.startsWith('rgb')) {
    const m = hex.match(/\d+/g);
    return [+m[0],+m[1],+m[2]];
  }
  const n = parseInt(hex.slice(1),16);
  return [(n>>16)&255,(n>>8)&255,n&255];
}

// ── Initialize ─────────────────────────────────────────────────────────────
planets.forEach((p,i) => {
  p.angle = (i / planets.length) * Math.PI * 2;  // stagger start positions
  buildTexture(p);
});

// ── 3D → 2D projection ────────────────────────────────────────────────────
function project(x3, y3, z3) {
  // Rotate around X axis (tilt)
  const cosX = Math.cos(viewAngleX), sinX = Math.sin(viewAngleX);
  const y2   = y3 * cosX - z3 * sinX;
  const z2   = y3 * sinX + z3 * cosX;
  // Rotate around Y axis (yaw)
  const cosY = Math.cos(viewAngleY), sinY = Math.sin(viewAngleY);
  const x2   = x3 * cosY - z2 * sinY;
  const z3f  = x3 * sinY + z2 * cosY;

  const fov  = 900;
  const dist = 800;
  const scale = fov / (fov + z3f + dist);
  return {
    sx: canvas.width/2  + x2 * scale,
    sy: canvas.height/2 + y2 * scale,
    scale,
    depth: z3f
  };
}

// ── Draw Sun ───────────────────────────────────────────────────────────────
function drawSun() {
  const p = project(0, 0, 0);
  const r = SUN_RADIUS * p.scale;

  // Glow layers
  [3.5, 2.5, 1.8, 1.3].forEach((mul, i) => {
    const g = ctx.createRadialGradient(p.sx, p.sy, r * 0.2, p.sx, p.sy, r * mul);
    const alphas = [0.06, 0.09, 0.14, 0.22];
    g.addColorStop(0, `rgba(255,200,60,${alphas[i]})`);
    g.addColorStop(1, 'rgba(255,100,0,0)');
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, r * mul, 0, Math.PI*2);
    ctx.fillStyle = g;
    ctx.fill();
  });

  // Sun sphere
  const sg = ctx.createRadialGradient(p.sx - r*0.3, p.sy - r*0.3, r*0.05, p.sx, p.sy, r);
  sg.addColorStop(0, '#fffbe0');
  sg.addColorStop(0.3, '#ffe060');
  sg.addColorStop(0.7, '#ff9010');
  sg.addColorStop(1,   '#c04000');
  ctx.beginPath();
  ctx.arc(p.sx, p.sy, r, 0, Math.PI*2);
  ctx.fillStyle = sg;
  ctx.fill();
}

// ── Draw orbit ring ────────────────────────────────────────────────────────
function drawOrbit(orbitRadius) {
  ctx.beginPath();
  // Draw orbit as an ellipse (projected circle)
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const x3 = orbitRadius * Math.cos(a);
    const z3 = orbitRadius * Math.sin(a);
    const pp = project(x3, 0, z3);
    if (i === 0) ctx.moveTo(pp.sx, pp.sy);
    else         ctx.lineTo(pp.sx, pp.sy);
  }
  ctx.strokeStyle = 'rgba(80,130,200,0.22)';
  ctx.lineWidth   = 0.8;
  ctx.stroke();
}

// ── Draw planet ────────────────────────────────────────────────────────────
function drawPlanet(p) {
  const x3 = p.orbitRadius * Math.cos(p.angle);
  const z3 = p.orbitRadius * Math.sin(p.angle);
  const pp = project(x3, 0, z3);
  const r  = p.size * pp.scale;

  // Saturn ring (behind)
  if (p.hasRing) drawSaturnRing(p, pp, r, true);

  // Draw textured sphere from offscreen canvas
  ctx.save();
  ctx.beginPath();
  ctx.arc(pp.sx, pp.sy, r, 0, Math.PI*2);
  ctx.clip();
  ctx.drawImage(p._tex, pp.sx - r, pp.sy - r, r*2, r*2);
  ctx.restore();

  // Limb shadow overlay
  const shadow = ctx.createRadialGradient(pp.sx + r*0.35, pp.sy + r*0.3, r*0.1, pp.sx, pp.sy, r);
  shadow.addColorStop(0, 'rgba(0,0,0,0)');
  shadow.addColorStop(0.6,'rgba(0,0,0,0)');
  shadow.addColorStop(1,  'rgba(0,0,0,0.65)');
  ctx.beginPath();
  ctx.arc(pp.sx, pp.sy, r, 0, Math.PI*2);
  ctx.fillStyle = shadow;
  ctx.fill();

  // Saturn ring (front)
  if (p.hasRing) drawSaturnRing(p, pp, r, false);

  // Moon (Earth only)
  if (p.hasMoon) {
    const mx3 = x3 + MOON.orbitRadius * Math.cos(MOON.angle) * 0.5;
    const mz3 = z3 + MOON.orbitRadius * Math.sin(MOON.angle) * 0.5;
    const my3 = MOON.orbitRadius * Math.sin(MOON.angle) * 0.5;
    const mp  = project(mx3, my3, mz3);
    const mr  = MOON.size * mp.scale;
    const mg  = ctx.createRadialGradient(mp.sx - mr*0.3, mp.sy - mr*0.3, mr*0.05, mp.sx, mp.sy, mr);
    mg.addColorStop(0, '#ddd');
    mg.addColorStop(0.7,'#aaa');
    mg.addColorStop(1,'#555');
    ctx.beginPath();
    ctx.arc(mp.sx, mp.sy, Math.max(mr,1.5), 0, Math.PI*2);
    ctx.fillStyle = mg;
    ctx.fill();
  }

  // Label
  ctx.fillStyle = 'rgba(180,210,255,0.75)';
  ctx.font      = `${Math.max(10, 11 * pp.scale)}px Segoe UI, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(p.name, pp.sx, pp.sy - r - 6);

  // Store screen pos for hover
  p._sx = pp.sx; p._sy = pp.sy; p._r = r;
}

function drawSaturnRing(p, pp, r, behind) {
  const rx  = r * 2.35;  // semi-major
  const ry  = r * 0.55 * Math.abs(Math.sin(viewAngleX + 0.01)); // squish
  const clipY = pp.sy;

  ctx.save();
  if (behind) {
    // only top half visible behind planet
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, clipY);
    ctx.clip();
  } else {
    // only bottom half in front
    ctx.beginPath();
    ctx.rect(0, clipY, canvas.width, canvas.height);
    ctx.clip();
  }

  // Ring bands
  const bands = 6;
  for (let b = bands-1; b >= 0; b--) {
    const t1 = b / bands, t2 = (b+1)/bands;
    const ro1 = r*1.33 + (rx - r*1.33)*t1;
    const ro2 = r*1.33 + (rx - r*1.33)*t2;
    const ry1 = ry * (ro1/rx), ry2 = ry * (ro2/rx);
    ctx.beginPath();
    ctx.ellipse(pp.sx, pp.sy, ro2, ry2, 0, 0, Math.PI*2);
    ctx.ellipse(pp.sx, pp.sy, ro1, ry1, 0, Math.PI*2, 0, true);
    const alpha = behind ? 0.35 : 0.55;
    const ringPalette = ['rgba(210,195,130,VAL)','rgba(180,165,100,VAL)','rgba(230,215,150,VAL)',
                         'rgba(200,180,110,VAL)','rgba(160,145,90,VAL)','rgba(240,225,160,VAL)'];
    ctx.fillStyle = ringPalette[b % ringPalette.length].replace('VAL', alpha);
    ctx.fill();
  }
  ctx.restore();
}

// ── Starfield ──────────────────────────────────────────────────────────────
const STARS = Array.from({length:1400}, () => ({
  x: (Math.random()-0.5) * canvas.width * 3,
  y: (Math.random()-0.5) * canvas.height * 3,
  r: Math.random() * 1.5 + 0.2,
  a: Math.random() * 0.9 + 0.1
}));

function drawStars() {
  STARS.forEach(s => {
    ctx.beginPath();
    ctx.arc(s.x + canvas.width/2, s.y + canvas.height/2, s.r, 0, Math.PI*2);
    ctx.fillStyle = `rgba(255,255,255,${s.a})`;
    ctx.fill();
  });
}

// ── Main loop ──────────────────────────────────────────────────────────────
let last = 0;
function loop(ts) {
  const dt = (ts - last) / 1000;
  last = ts;

  if (!paused) {
    time += dt * speedMult;
    planets.forEach(p => {
      p.angle += p.speed * dt * speedMult * 0.18;
    });
    MOON.angle += MOON.speed * dt * speedMult * 0.18;
  }

  // Smooth view transition
  viewAngleX += (targetViewX - viewAngleX) * 0.08;

  // Clear
  ctx.fillStyle = '#000005';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Stars
  drawStars();

  // Depth-sort: draw back-to-front
  // Orbits first
  if (showOrbits) {
    planets.forEach(p => drawOrbit(p.orbitRadius));
  }

  // Sort planets by depth
  const sorted = [...planets].sort((a,b) => {
    const az = a.orbitRadius * Math.sin(a.angle);
    const bz = b.orbitRadius * Math.sin(b.angle);
    const pa = project(a.orbitRadius * Math.cos(a.angle), 0, az);
    const pb = project(b.orbitRadius * Math.cos(b.angle), 0, bz);
    return pa.depth - pb.depth; // back to front
  });

  // Draw sun + planets
  drawSun();
  sorted.forEach(p => drawPlanet(p));

  requestAnimationFrame(loop);
}
requestAnimationFrame(ts => { last = ts; loop(ts); });

// ── Controls ───────────────────────────────────────────────────────────────
document.getElementById('pauseBtn').addEventListener('click', function() {
  paused = !paused;
  this.textContent = paused ? '▶ Resume' : '⏸ Pause';
  this.classList.toggle('active', paused);
});

document.getElementById('speedSlider').addEventListener('input', function() {
  speedMult = parseFloat(this.value);
});

document.getElementById('topBtn').addEventListener('click', function() {
  targetViewX = 0.05;
  this.classList.add('active');
  document.getElementById('sideBtn').classList.remove('active');
});

document.getElementById('sideBtn').addEventListener('click', function() {
  targetViewX = 1.35;
  this.classList.add('active');
  document.getElementById('topBtn').classList.remove('active');
});

document.getElementById('orbitsBtn').addEventListener('click', function() {
  showOrbits = !showOrbits;
  this.textContent  = showOrbits ? 'Orbits On' : 'Orbits Off';
  this.classList.toggle('active', showOrbits);
});

// ── Mouse drag to rotate ───────────────────────────────────────────────────
canvas.addEventListener('mousedown', e => {
  dragging = true;
  lastMouse = {x: e.clientX, y: e.clientY};
});
window.addEventListener('mousemove', e => {
  if (!dragging) {
    // Tooltip
    const tip = document.getElementById('tooltip');
    let hit = null;
    planets.forEach(p => {
      if (p._sx && Math.hypot(e.clientX - p._sx, e.clientY - p._sy) < p._r + 8) hit = p;
    });
    if (hit) {
      tip.style.display = 'block';
      tip.style.left = (e.clientX + 16) + 'px';
      tip.style.top  = (e.clientY - 10) + 'px';
      tip.innerHTML = `<strong>${hit.name}</strong>Orbital speed: ${hit.speed.toFixed(3)}× Earth`;
    } else {
      tip.style.display = 'none';
    }
    return;
  }
  const dx = e.clientX - lastMouse.x;
  const dy = e.clientY - lastMouse.y;
  viewAngleY  += dx * 0.006;
  targetViewX += dy * 0.006;
  targetViewX  = Math.max(0.01, Math.min(Math.PI/2, targetViewX));
  lastMouse = {x: e.clientX, y: e.clientY};
});
window.addEventListener('mouseup', () => { dragging = false; });

// Touch support
canvas.addEventListener('touchstart', e => {
  const t = e.touches[0];
  dragging = true;
  lastMouse = {x: t.clientX, y: t.clientY};
}, {passive:true});
canvas.addEventListener('touchmove', e => {
  if (!dragging) return;
  const t = e.touches[0];
  const dx = t.clientX - lastMouse.x;
  const dy = t.clientY - lastMouse.y;
  viewAngleY  += dx * 0.006;
  targetViewX += dy * 0.006;
  targetViewX  = Math.max(0.01, Math.min(Math.PI/2, targetViewX));
  lastMouse = {x: t.clientX, y: t.clientY};
  e.preventDefault();
}, {passive:false});
canvas.addEventListener('touchend', () => { dragging = false; });

// Scroll to zoom (visual: adjust tilt a bit)
canvas.addEventListener('wheel', e => {
  targetViewX = Math.max(0.01, Math.min(Math.PI/2, targetViewX + e.deltaY * 0.001));
}, {passive:true});
