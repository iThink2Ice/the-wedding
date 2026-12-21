const unit = t => Math.max(0, Math.min(1, t));
const ease = t => unit(t)**2 * (3 - 2*unit(t));

export function firstArrival() {
  if (location.hash || scrollY || matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    if (sessionStorage.getItem('ring-arrival')) return false;
    sessionStorage.setItem('ring-arrival', 'seen');
  } catch { /* Local previews can disable storage. */ }
  return true;
}

// The paper stays still. Only the mesh rises, with a diffuse shadow and
// a much tighter contact shadow that vanishes as the rim leaves the page.
function elevation(wheel, height) {
  const h = Math.max(0, height);
  const style = wheel.style;
  style.setProperty('--air', Math.min(1, h / 180));
  style.setProperty('--contact', Math.exp(-h / 6));
  style.setProperty('--rise', -h + 'px');
}

export function arrival(wheel, pose) {
  const intro = document.querySelectorAll('header h1, header .welcome');
  const details = document.querySelectorAll('.marker, #gesture, .content-wrap, footer');
  const distance = wheel.getBoundingClientRect().bottom + wheel.offsetHeight;
  const impact = .5 + .90;
  const gravity = 2 * distance / .90**2;

  function frame(t) {
    const elapsed = t - impact;
    const fall = unit((t - .5) / .90);
    let height = distance * (1 - fall**2);
    // Ballistic arcs with diminishing impact velocity after each collision.
    let remaining = elapsed;
    for (let duration = .32; duration > .03 && remaining >= 0; duration *= .38) {
      if (remaining < duration) {
        height = gravity * remaining * (duration - remaining) / 2;
        break;
      }
      remaining -= duration;
    }
    const age = Math.max(0, elapsed);
    const rock = Math.exp(-4.9 * age) * Math.cos(26 * age) * (1 - ease(age - .55));
    pose.pitch = 1.48*(1 - fall) + .105*rock;
    pose.bank = -.42*(1 - fall) - .105*rock;
    pose.yaw = -2.6*(1 - fall) - .36*(1 - ease(age/.46))
      + .105 * Math.sin(Math.PI * ease((t - 2.58)/.62));
    pose.shine = ease((t - 2.04)/.72);
    // Lift the centre while rocking around the lowest point on the rim.
    elevation(wheel, height + wheel.offsetWidth*.041*Math.abs(rock));
    intro.forEach((element, i) => element.style.opacity = ease((t - i*.14)/.48));
    details.forEach(element => element.style.opacity = ease((t - 1.95)/.64));
    return t < 3.2;
  }
  function finish() {
    pose.pitch = pose.bank = pose.yaw = pose.shine = 0;
    elevation(wheel, 0);
    for (const element of [...intro, ...details]) element.style.opacity = '';
  }
  frame(0);
  return {frame, finish};
}

export function movable(wheel, cancelNavigation) {
  const pointers = new Map();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let origin, returning, landing;
  function centre() {
    const points = [...pointers.values()];
    return points.reduce((p, e) => ({
      x:p.x + e.clientX / points.length, y:p.y + e.clientY / points.length
    }), {x:0, y:0});
  }
  function release() {
    pointers.clear();
    if (!origin) return;
    origin = null;
    const from = wheel.style.translate;
    wheel.style.translate = '';
    wheel.classList.remove('carried');
    if (reduced.matches) return elevation(wheel, 0);
    const duration = from ? 420 : 150;
    if (from) {
      returning = wheel.animate([{translate:from}, {translate:'0px 0px'}],
        {duration, easing:'cubic-bezier(.22,.85,.29,1.05)'});
    }
    const start = performance.now();
    function settle(now) {
      const t = unit((now - start)/duration);
      elevation(wheel, 12*(1 - t*t));
      if (t < 1) landing = requestAnimationFrame(settle);
    }
    landing = requestAnimationFrame(settle);
  }
  // Two fingers on the band carry it. A single finger can scroll normally.
  wheel.addEventListener('touchmove', event => {
    if (origin && event.touches.length === 2 && event.cancelable) event.preventDefault();
  }, {passive:false});
  wheel.addEventListener('contextmenu', event => event.preventDefault());
  wheel.addEventListener('pointerdown', event => {
    if (landing) {
      cancelAnimationFrame(landing);
      landing = null;
      elevation(wheel, 0);
    }
    returning?.cancel();
    if (origin || (event.pointerType !== 'touch' && event.button !== 2)) return;
    pointers.set(event.pointerId, event);
    wheel.setPointerCapture(event.pointerId);
    if (event.pointerType === 'touch' && pointers.size < 2) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelNavigation();
    origin = {...centre(), box:wheel.getBoundingClientRect()};
    wheel.classList.add('carried');
    elevation(wheel, reduced.matches ? 0 : 12);
  }, true);
  wheel.addEventListener('pointermove', event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, event);
    if (!origin) return;
    event.stopImmediatePropagation();
    const {box} = origin;
    const point = centre();
    const dx = Math.max(-box.left, Math.min(innerWidth - box.right, point.x - origin.x));
    const dy = Math.max(-box.top + 12, Math.min(innerHeight - box.bottom, point.y - origin.y));
    wheel.style.translate = dx + 'px ' + dy + 'px';
  }, true);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    wheel.addEventListener(type, event => {
      if (pointers.delete(event.pointerId) && origin) release();
    }, true);
  }
  for (const type of ['blur', 'resize', 'scroll', 'keydown']) window.addEventListener(type, release);
}
