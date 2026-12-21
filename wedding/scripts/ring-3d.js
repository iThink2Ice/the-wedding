import { arrival, firstArrival, movable } from './ring-motion.js';
import polishedBand from '../public/images/polished-band.webp';
import {
  CanvasTexture, Euler, Matrix4, LatheGeometry, Mesh, OrthographicCamera, RepeatWrapping,
  Scene, ShaderMaterial, SRGBColorSpace, TextureLoader, Vector2, WebGLRenderer,
} from 'three';

const tau = Math.PI * 2;
const restingTilt = .285;

function makeBand() {
  // A convex outside and rounded edges meet a flatter comfort-fit interior.
  const profile = [];
  const segments = 64;
  for (let i = 0; i <= segments; i++) {
    const angle = tau * i / segments - Math.PI / 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const radius = .937 + .063 * Math.sign(c) * Math.pow(Math.abs(c), c > 0 ? .87 : .38);
    profile.push(new Vector2(radius, .224 * Math.sign(s) * Math.pow(Math.abs(s), .68)));
  }
  const geometry = new LatheGeometry(profile, 192, -Math.PI);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) {
    const point = profile[i % profile.length];
    const inside = point.x < .937;
    // Each face occupies its own half of the engraving atlas. The inner
    // lettering reads from the opposite side of the cylinder.
    const u = inside ? .5 - uv.getX(i) : uv.getX(i);
    uv.setXY(i, u, (inside ? .25 : .75) + point.y * 1.07);
  }
  return geometry;
}

function makeEngravings(labels) {
  const tile = document.createElement('canvas');
  tile.width = 4096;
  tile.height = 448;
  const pen = tile.getContext('2d');
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillStyle = 'white';
  function engrave(text, x, y, width) {
    pen.fillText(text, x, y, width);
    // Shave the edges of the letterforms without shrinking the inscription.
    pen.save();
    pen.globalCompositeOperation = 'destination-out';
    pen.globalAlpha = .68;
    pen.lineWidth = 1.4;
    pen.strokeText(text, x, y, width);
    pen.restore();
  }
  const small = matchMedia('(max-width: 600px)').matches;
  pen.font = small ? 'italic 96px Georgia, serif' : 'italic 86px Georgia, serif';
  const spacing = tile.width / labels.length;
  labels.forEach((title, i) => engrave(title, tile.width / 2 + i * spacing, 112, spacing * .86));
  // Repeat across the edge so the last two titles wrap onto the back.
  labels.forEach((title, i) => engrave(title, -tile.width / 2 + i * spacing, 112, spacing * .86));
  pen.font = small ? '68px Georgia, serif' : '60px Georgia, serif';
  engrave('Beatriz & Daniel · 26-06-2027', tile.width / 2, 336);
  const texture = new CanvasTexture(tile);
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function goldMaterial(labels, finish) {
  return new ShaderMaterial({
    transparent: true,
    uniforms: {
      engraving: {value: makeEngravings(labels)},
      finish: {value: finish},
      studioWeight: {value: 0},
      shine: {value: 0},
      reference: {value: new Matrix4()},
      lean: {value: new Vector2()},
    },
    vertexShader: `
      uniform mat4 reference;
      varying vec2 lettering;
      varying vec3 surfaceNormal;
      varying vec2 studioUV;
      varying float depth;
      void main() {
        lettering = uv;
        surfaceNormal = normalMatrix * normal;
        vec4 viewPosition = modelViewMatrix * vec4(position,1.);
        gl_Position = projectionMatrix * viewPosition;
        // Project the original studio reflections onto the lathed metal from
        // the fixed viewing direction. Only the cut lettering turns with the band.
        vec3 studioPosition = (reference * vec4(position,1.)).xyz;
        depth = studioPosition.z;
        studioUV = vec2(.495, .492) + studioPosition.xy * vec2(.448, .937);
      }
    `,
    fragmentShader: `
      uniform sampler2D engraving;
      uniform sampler2D finish;
      uniform float studioWeight;
      uniform float shine;
      uniform vec2 lean;
      varying vec2 lettering;
      varying vec3 surfaceNormal;
      varying vec2 studioUV;
      varying float depth;

      // Studio lights expressed in reflection space stay fixed as the band spins.
      float strip(float x, float center, float width) {
        float d = (x - center) / width;
        return exp(-d*d);
      }
      void main() {
        // Foreshorten and soften incisions at grazing angles near either edge.
        float edge = smoothstep(.055, .20, min(studioUV.x, 1. - studioUV.x));
        // Taper partially covered edges, preserving fine strokes at header size.
        float ink = texture2D(engraving, lettering).a;
        float detail = 1. - smoothstep(.003, .009, fwidth(lettering.y));
        float cut = pow(ink, .82 + .25*detail) * mix(1., edge, studioWeight);
        vec2 bevel = vec2(dFdx(cut), dFdy(cut));
        vec3 n = normalize(surfaceNormal + vec3(bevel * .48, 0.));
        vec3 r = reflect(vec3(0.,0.,-1.),n);
        float horizon = r.y + .09*r.x;
        vec3 champagne = vec3(.91,.56,.25);
        vec3 color = champagne * (.75 + .23*r.z + .08*r.x);
        color += vec3(.12,.115,.09) * strip(horizon,-.45,.42);
        color *= 1. - .91*strip(horizon,.41,.19);
        color *= 1. - .54*strip(horizon,.05,.067);
        color += vec3(.16,.12,.08)*strip(horizon,-.21,.14);
        color *= 1. - .58*strip(horizon,-.92,.17);
        color += vec3(.55,.53,.42) * strip(horizon,.76,.14);
        float window = (1. - smoothstep(.245,.31,abs(r.x+.62)))
                     * (1. - smoothstep(.32,.44,abs(r.y-.13)))
                     * smoothstep(.04,.31,r.z);
        window *= 1. - .66*strip(r.x,-.60,.014);
        window *= 1. - .62*strip(r.y,.14,.026);
        color = mix(color, vec3(1.,.96,.84), window);
        color += vec3(.50,.45,.37)*strip(r.x,.67,.14)*strip(r.y,.16,.46);
        color *= 1. - .32 * strip(r.x,.92,.07) * strip(r.y,.15,.65);
        color *= .65 + .35*smoothstep(0.,.26,n.z);
        // Away from the reference angle the studio lights above take over,
        // including the reverse side exposed by the toss.
        vec4 studio = texture2D(finish, studioUV);
        // The studio photograph includes the front lip. Mask it out where
        // pitching forward exposes previously hidden parts of the inner wall.
        float x = (studioUV.x - .495) / .385;
        float innerEdge = .385 + .23 * sqrt(max(0., 1. - x*x));
        if (depth < 0.) studio.a *= smoothstep(innerEdge-.005, innerEdge, studioUV.y);
        float fill = strip(studioUV.x,.49,.28);
        studio.rgb += vec3(.13,.135,.11) * fill *
          (strip(studioUV.y,.72,.16) + .55*strip(studioUV.y,.23,.17));
        // A soft moving reflection across the curved shoulders.
        float gleam = strip(r.x, .48 - lean.x*.36, .18) * strip(r.y, .26 + lean.y*.25, .48);
        studio.rgb += vec3(.32,.28,.21) * gleam * min(1., length(lean));
        color = mix(color, studio.rgb, studioWeight * smoothstep(.05,.70,studio.a));
        float sweep = strip(studioUV.x + .14*studioUV.y, shine*1.6-.23, .085);
        color += vec3(.32,.29,.21) * sweep * sin(3.14159*shine) * (.35 + .65*abs(r.y));
        // Keep the airborne metal opaque while the studio reflection blends in.
        float coverage = mix(1., smoothstep(.2,.8,studio.a), smoothstep(.88,1.,studioWeight));
        // Keep the reflected gold in the groove, with opposing lit and shaded lips.
        float lip = bevel.y - .35*bevel.x;
        color *= 1. - vec3(.70,.77,.83)*cut;
        color *= 1. - .18*max(0., -lip);
        color += vec3(.42,.33,.20)*max(0., lip);
        gl_FragColor = vec4(color,coverage);
        #include <colorspace_fragment>
      }
    `,
  });
}

const clamp = value => Math.max(-1, Math.min(1, value));

function controlView(canvas, pose, lean, render) {
  const wheel = canvas.closest('.wheel');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const target = new Vector2();
  let opening = firstArrival() ? arrival(wheel, pose) : null;
  let start, previous, frame;
  let dockTarget = 0, speed = 0;
  let idleTimer, glintStart;

  // One reminder per pause. The renderer sleeps between gestures.
  function deferGlint() {
    clearTimeout(idleTimer);
    if (reduced.matches || document.hidden) return;
    idleTimer = setTimeout(() => {
      if (opening || wheel.matches(':active') || document.hidden) return;
      glintStart = performance.now();
      schedule();
    }, 5600);
  }
  for (const type of ['scroll', 'pointerdown', 'pointerup', 'keydown', 'visibilitychange']) {
    document.addEventListener(type, deferGlint, {passive:true});
  }
  deferGlint();

  function dock(progress) {
    if (dockTarget === progress) return;
    dockTarget = progress;
    if (!opening) schedule();
  }

  function float(dt) {
    // Damped spring on perspective and height only. The hit area remains
    // locked to the scroll position even on a quick change of direction.
    let remaining = Math.min(64, dt) / 1000;
    while (remaining > 0) {
      const step = Math.min(remaining, 1/120);
      speed += (400*(dockTarget - pose.dock) - 30*speed)*step;
      pose.dock += speed*step;
      remaining -= step;
    }
    if (reduced.matches || (Math.abs(dockTarget - pose.dock) < .001 && Math.abs(speed) < .02)) {
      pose.dock = dockTarget;
      speed = 0;
    }
    wheel.style.setProperty('--hover-height', Math.max(0, pose.dock));
    if (glintStart != null) {
      const t = (performance.now() - glintStart)/950;
      if (t >= 1 || reduced.matches) glintStart = null;
      pose.shine = glintStart == null ? 0 : t;
    }
  }

  function schedule() {
    if (!document.hidden && !frame) frame = requestAnimationFrame(update);
  }
  function update(now) {
    frame = 0;
    const dt = previous === undefined ? 16 : now - previous;
    previous = now;
    if (opening) {
      start ??= now;
      if (!opening.frame((now - start)/1000)) interrupt();
    } else {
      float(dt);
      lean.lerp(target, 1 - Math.exp(-Math.min(dt, 50) / 110));
      if (lean.distanceTo(target) < .002) lean.copy(target);
    }
    render();
    if (opening || !lean.equals(target) || pose.dock !== dockTarget || glintStart != null) schedule();
    else previous = undefined;
  }
  function interrupt() {
    if (!opening) return;
    opening.finish();
    opening = null;
    pose.opening = false;
    render();
  }
  for (const type of ['pointerdown', 'keydown', 'scroll', 'hashchange']) {
    window.addEventListener(type, interrupt, {passive:true, capture:true});
  }
  reduced.addEventListener('change', () => {
    interrupt();
    deferGlint();
    float(0);
    lean.set(0, 0);
    target.set(0, 0);
    render();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      glintStart = null;
      pose.shine = 0;
    } else schedule();
  });
  function aim(x, y) {
    if (reduced.matches || document.hidden) return;
    target.set(clamp(x), clamp(y));
    if (!opening) schedule();
  }
  wheel.addEventListener('pointermove', event => {
    const rect = wheel.getBoundingClientRect();
    aim(2*(event.clientX - rect.left)/rect.width - 1, 2*(event.clientY - rect.top)/rect.height - 1);
  });
  for (const type of ['pointerleave', 'pointercancel', 'lostpointercapture']) {
    wheel.addEventListener(type, () => aim(0, 0));
  }
  // Use relative device angles where available. Touch still works without
  // asking for motion permissions on phones that restrict sensor access.
  let baseline;
  window.addEventListener('orientationchange', () => { baseline = null; });
  window.addEventListener('deviceorientation', ({beta, gamma}) => {
    if (beta == null || gamma == null || document.hidden || reduced.matches || opening || wheel.matches(':active')) return;
    baseline ??= {beta, gamma};
    const a = (screen.orientation?.angle ?? 0) * Math.PI / 180;
    const x = (gamma - baseline.gamma)/20;
    const y = (beta - baseline.beta)/20;
    const horizontal = clamp(x*Math.cos(a) + y*Math.sin(a));
    const vertical = clamp(y*Math.cos(a) - x*Math.sin(a));
    // Ignore sensor jitter smaller than about one degree.
    if (Math.hypot(horizontal-target.x, vertical-target.y) >= .05) aim(horizontal, vertical);
  });
  pose.opening = !!opening;
  return {dock, reveal() { if (opening) schedule(); else render(); }};
}

// Estimate release speed over a short trailing window, in degrees per ms.
function sampleDrag(drag, angle, time) {
  const samples = drag.samples ??= [];
  samples.push({angle, time});
  while (samples.length > 2 && samples[1].time < time - 90) samples.shift();
}

function coast(drag, angle, time, step, touch) {
  const first = drag.samples[0];
  const last = drag.samples.at(-1);
  if (time - last.time > 80 || Math.abs(last.angle - first.angle) < 6) return;
  const speed = clamp((last.angle - first.angle) / Math.max(24, time - first.time));
  if (Math.abs(speed) < .22) return;
  // Keep the flick on a phone to one chapter, even on the compact band.
  const origin = Math.round(drag.startAngle / step);
  const projected = Math.round((angle + speed * Math.abs(speed) * step * 1.65) / step);
  const target = (touch ? origin + clamp(projected - origin) : projected) * step;
  const travel = (target - angle) / speed;
  if (travel < 20) return;
  // Match the initial derivative of the cubic ease to the flick.
  return {target, duration: Math.min(650, Math.max(180, 3 * travel))};
}

window.createGoldRing = (canvas, labels) => {
  const gl = canvas.getContext('webgl2', {alpha:true, antialias:true});
  if (!gl) {
    canvas.previousElementSibling.src = polishedBand;
    return null;
  }
  const renderer = new WebGLRenderer({canvas, context:gl, alpha:true, antialias:true});
  const camera = new OrthographicCamera(-1.13, 1.13, 1.75, -1.75, .1, 10);
  camera.position.z = 4;
  const scene = new Scene();
  let ready = false;
  const finish = new TextureLoader().load(polishedBand, () => {
    ready = true;
    reveal();
  });
  finish.colorSpace = SRGBColorSpace;
  const band = new Mesh(makeBand(), goldMaterial(labels, finish));
  scene.add(band);
  canvas.classList.add('three-ring');
  const reference = new Euler();
  const {lean, reference: projection} = band.material.uniforms;
  const pose = {pitch:0, bank:0, yaw:0, shine:0, dock:0};
  const {reveal, dock} = controlView(canvas, pose, lean.value, () => draw(rotation));
  let rotation = 0;
  let tall;
  function draw(degrees) {
    rotation = degrees;
    if (tall !== pose.opening) resize();
    const yaw = degrees * Math.PI / 180 + pose.yaw;
    band.material.uniforms.shine.value = pose.shine;
    projection.value.makeRotationFromEuler(reference.set(restingTilt, yaw, 0, 'ZXY'));
    band.rotation.set(restingTilt + pose.pitch - .048*pose.dock + lean.value.y*(.055 - .028*pose.dock),
      yaw, pose.bank - lean.value.x*.075, 'ZXY');
    band.position.y = pose.dock*.047;
    const blend = Math.min(1, Math.abs(pose.pitch)*.55 / .19);
    band.material.uniforms.studioWeight.value = ready ? 1 - blend * blend * (3 - 2 * blend) : 0;
    if (ready && !document.hidden) renderer.render(scene, camera);
  }

  function resize() {
    // Only the tumbling introduction needs space beyond the rim.
    tall = pose.opening;
    canvas.classList.toggle('compact-buffer', !tall);
    camera.top = tall ? 1.75 : .70;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    const width = Math.min(1024, Math.round(canvas.clientWidth * Math.min(2.5, Math.max(2, devicePixelRatio))));
    const height = Math.round(width * camera.top / camera.right);
    if (width && (canvas.width !== width || canvas.height !== height)) renderer.setSize(width, height, false);
  }
  draw.is3D = true;
  draw.dock = dock;
  draw.movable = movable;
  draw.sampleDrag = sampleDrag;
  draw.coast = coast;
  resize();
  new ResizeObserver(() => { resize(); draw(rotation); }).observe(canvas);
  return draw;
};
