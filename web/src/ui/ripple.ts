const HOST_SELECTOR = [
  'button',
  'a.btn',
  'a.nav-item',
  'a.landing-cta',
  'a.landing-cta-ghost',
  '.landing-tab',
  '.games-card',
  '[role="button"]',
  '[role="tab"]',
].join(',');

const LAYER_CLASS = 'ripple-layer';
const OVERLAY_ID = 'ripple-overlay-root';

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hostFrom(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const host = target.closest(HOST_SELECTOR);
  if (!(host instanceof HTMLElement)) return null;
  if (host.dataset.ripple === 'off') return null;
  if (host.matches(':disabled, [aria-disabled="true"]')) return null;
  if (host.closest('[data-ripple="off"]')) return null;
  return host;
}

function overlayRoot(): HTMLElement {
  const existing = document.getElementById(OVERLAY_ID);
  if (existing) return existing;
  const root = document.createElement('div');
  root.id = OVERLAY_ID;
  root.className = 'ripple-overlay-root';
  root.setAttribute('aria-hidden', 'true');
  document.body.append(root);
  return root;
}

function spawnRipple(host: HTMLElement, clientX: number, clientY: number) {
  if (prefersReducedMotion()) return;
  const rect = host.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return;
  const style = getComputedStyle(host);
  const layer = document.createElement('span');
  layer.className = LAYER_CLASS;
  layer.style.left = `${rect.left}px`;
  layer.style.top = `${rect.top}px`;
  layer.style.width = `${rect.width}px`;
  layer.style.height = `${rect.height}px`;
  layer.style.borderRadius = style.borderRadius;
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const radius = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
  const ink = document.createElement('span');
  ink.className = 'ripple-ink';
  ink.style.width = `${radius * 2}px`;
  ink.style.height = `${radius * 2}px`;
  ink.style.left = `${x}px`;
  ink.style.top = `${y}px`;
  ink.style.color = style.color;
  layer.append(ink);
  overlayRoot().append(layer);
  const done = () => {
    layer.remove();
  };
  ink.addEventListener('animationend', done, { once: true });
  if (ink.getAnimations().length === 0) done();
  else window.setTimeout(done, 1200);
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return;
  const host = hostFrom(event.target);
  if (!host) return;
  spawnRipple(host, event.clientX, event.clientY);
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (event.repeat) return;
  const host = hostFrom(event.target);
  if (!host) return;
  if (host instanceof HTMLAnchorElement && event.key === ' ') return;
  const rect = host.getBoundingClientRect();
  spawnRipple(host, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

/** Material-style press wave for buttons, cards, and nav items. */
export function initRipple(): void {
  if (typeof document === 'undefined') return;
  if (document.documentElement.dataset.rippleReady === '1') return;
  document.documentElement.dataset.rippleReady = '1';
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown, true);
}
