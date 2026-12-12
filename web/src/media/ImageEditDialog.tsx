import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

type AspectKey = 'free' | '1:1' | '4:3' | '16:9' | '3:4' | '9:16';
type TabId = 'crop' | 'adjust' | 'effects' | 'resize' | 'text' | 'frames';
type TextColor = 'white' | 'black' | 'chrome';
type TextAnchor = 'center' | 'top' | 'bottom' | 'custom';
type FrameWeight = 'none' | 'thin' | 'medium' | 'thick';
type FrameColor = 'chrome' | 'white' | 'black' | 'gold';
type ResizePreset = 'original' | '1080' | '720' | '512';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'crop', label: 'Crop' },
  { id: 'adjust', label: 'Adjust' },
  { id: 'effects', label: 'Effects' },
  { id: 'resize', label: 'Resize' },
  { id: 'text', label: 'Text' },
  { id: 'frames', label: 'Frames' },
];

const ASPECTS: Array<{ key: AspectKey; label: string; value: number | null }> = [
  { key: 'free', label: 'Free', value: null },
  { key: '1:1', label: '1:1', value: 1 },
  { key: '4:3', label: '4:3', value: 4 / 3 },
  { key: '16:9', label: '16:9', value: 16 / 9 },
  { key: '3:4', label: '3:4', value: 3 / 4 },
  { key: '9:16', label: '9:16', value: 9 / 16 },
];

type EffectId =
  | 'original'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'mono'
  | 'fade'
  | 'contrast'
  | 'soft'
  | 'hdr';

const EFFECTS: Array<{ id: EffectId; label: string; filter: string }> = [
  { id: 'original', label: 'Original', filter: 'none' },
  {
    id: 'vivid',
    label: 'Vivid',
    filter: 'saturate(1.45) contrast(1.12) brightness(1.04)',
  },
  {
    id: 'warm',
    label: 'Warm',
    filter: 'sepia(0.28) saturate(1.15) brightness(1.05)',
  },
  {
    id: 'cool',
    label: 'Cool',
    filter: 'hue-rotate(195deg) saturate(0.95) brightness(1.02)',
  },
  { id: 'mono', label: 'Mono', filter: 'grayscale(1) contrast(1.08)' },
  {
    id: 'fade',
    label: 'Fade',
    filter: 'contrast(0.88) brightness(1.08) saturate(0.75)',
  },
  {
    id: 'contrast',
    label: 'Punch',
    filter: 'contrast(1.35) saturate(1.1)',
  },
  {
    id: 'soft',
    label: 'Soft',
    filter: 'brightness(1.08) contrast(0.92) saturate(1.05) blur(0.3px)',
  },
  {
    id: 'hdr',
    label: 'HDR',
    filter: 'contrast(1.28) saturate(1.35) brightness(1.06)',
  },
];

const STICKER_EMOJIS = ['🔥', '⚡', '👑', '🎯', '❤️', '⭐'] as const;

const FRAME_COLORS: Record<FrameColor, string> = {
  chrome: '#c9ccd1',
  white: '#f5f5f7',
  black: '#0a0a0c',
  gold: '#d4a84b',
};

const TEXT_COLORS: Record<TextColor, string> = {
  white: '#ffffff',
  black: '#0a0a0c',
  chrome: '#c9ccd1',
};

const PRESET_KEY = 'sacred-img-presets';
const COMING_SOON = ['Background Remover', 'Object Eraser', 'Retouch'] as const;

type Rect = { x: number; y: number; w: number; h: number };
type OverlayPos = { x: number; y: number }; // 0–1 within crop

type AdjustState = {
  brightness: number;
  contrast: number;
  saturate: number;
  exposure: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  sharpness: number;
  blur: number;
  vignette: number;
  hue: number;
  lightness: number;
};

type SavedPreset = {
  name: string;
  effect: EffectId;
} & AdjustState;

type Sticker = {
  id: string;
  emoji: string;
  pos: OverlayPos;
};

const DEFAULT_ADJUST: AdjustState = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  exposure: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  sharpness: 0,
  blur: 0,
  vignette: 0,
  hue: 0,
  lightness: 100,
};

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function fitContain(
  srcW: number,
  srcH: number,
  boxW: number,
  boxH: number,
): Rect {
  if (boxW <= 0 || boxH <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const scale = Math.min(boxW / srcW, boxH / srcH);
  const w = srcW * scale;
  const h = srcH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

function initialCrop(display: Rect, aspect: number | null): Rect {
  if (display.w <= 0 || display.h <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  if (!aspect) {
    return { x: display.x, y: display.y, w: display.w, h: display.h };
  }
  let w = display.w;
  let h = w / aspect;
  if (h > display.h) {
    h = display.h;
    w = h * aspect;
  }
  return {
    x: display.x + (display.w - w) / 2,
    y: display.y + (display.h - h) / 2,
    w,
    h,
  };
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

async function bakeTransform(
  url: string,
  kind: 'rotate90' | 'flipH' | 'flipV',
): Promise<{ url: string; w: number; h: number }> {
  const img = await loadImage(url);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  if (kind === 'rotate90') {
    canvas.width = img.naturalHeight;
    canvas.height = img.naturalWidth;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  } else if (kind === 'flipH') {
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0);
  } else {
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    ctx.translate(0, canvas.height);
    ctx.scale(1, -1);
    ctx.drawImage(img, 0, 0);
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.95),
  );
  if (!blob) throw new Error('Could not transform');
  return {
    url: URL.createObjectURL(blob),
    w: canvas.width,
    h: canvas.height,
  };
}

function buildCssFilter(effect: EffectId, adj: AdjustState): string {
  const parts: string[] = [];
  const fx = EFFECTS.find((e) => e.id === effect)?.filter ?? 'none';
  if (fx !== 'none') parts.push(fx);

  const bright =
    (adj.brightness / 100) *
    (1 + adj.exposure / 100) *
    (adj.lightness / 100);
  parts.push(`brightness(${bright})`);
  parts.push(`contrast(${adj.contrast}%)`);
  parts.push(`saturate(${adj.saturate}%)`);

  if (adj.hue) parts.push(`hue-rotate(${adj.hue}deg)`);

  // Temperature: warm → sepia, cool → blue hue
  if (adj.temperature > 0) {
    parts.push(`sepia(${adj.temperature / 200})`);
    parts.push(`saturate(${1 + adj.temperature / 250})`);
  } else if (adj.temperature < 0) {
    parts.push(`hue-rotate(${adj.temperature * 0.35}deg)`);
    parts.push(`saturate(${1 + Math.abs(adj.temperature) / 300})`);
  }

  if (adj.tint) parts.push(`hue-rotate(${adj.tint * 0.4}deg)`);
  if (adj.blur > 0) parts.push(`blur(${(adj.blur / 100) * 4}px)`);

  return parts.join(' ');
}

function applyHighlightShadow(
  data: ImageData,
  highlights: number,
  shadows: number,
) {
  if (!highlights && !shadows) return;
  const d = data.data;
  const hAmt = highlights / 100;
  const sAmt = shadows / 100;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]!;
    const g = d[i + 1]!;
    const b = d[i + 2]!;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    let factor = 1;
    if (lum > 0.55) {
      const t = (lum - 0.55) / 0.45;
      factor += hAmt * t * 0.55;
    } else if (lum < 0.45) {
      const t = (0.45 - lum) / 0.45;
      factor += sAmt * t * 0.55;
    }
    d[i] = clamp(Math.round(r * factor), 0, 255);
    d[i + 1] = clamp(Math.round(g * factor), 0, 255);
    d[i + 2] = clamp(Math.round(b * factor), 0, 255);
  }
}

function applySharpen(data: ImageData, amount: number) {
  if (amount <= 0) return;
  const w = data.width;
  const h = data.height;
  const src = new Uint8ClampedArray(data.data);
  const d = data.data;
  const strength = amount / 100;
  const kernel = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let ki = 0;
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const idx = ((y + ky) * w + (x + kx)) * 4;
          const k = kernel[ki++]!;
          r += src[idx]! * k;
          g += src[idx + 1]! * k;
          b += src[idx + 2]! * k;
        }
      }
      const oi = (y * w + x) * 4;
      d[oi] = clamp(
        Math.round(src[oi]! * (1 - strength) + r * strength),
        0,
        255,
      );
      d[oi + 1] = clamp(
        Math.round(src[oi + 1]! * (1 - strength) + g * strength),
        0,
        255,
      );
      d[oi + 2] = clamp(
        Math.round(src[oi + 2]! * (1 - strength) + b * strength),
        0,
        255,
      );
    }
  }
}

function applyAutoLevels(data: ImageData) {
  const d = data.data;
  let min = 255;
  let max = 0;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    if (lum < min) min = lum;
    if (lum > max) max = lum;
  }
  const range = Math.max(1, max - min);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clamp(Math.round(((d[i]! - min) / range) * 255), 0, 255);
    d[i + 1] = clamp(Math.round(((d[i + 1]! - min) / range) * 255), 0, 255);
    d[i + 2] = clamp(Math.round(((d[i + 2]! - min) / range) * 255), 0, 255);
  }
}

function applyVignette(ctx: CanvasRenderingContext2D, amount: number) {
  if (amount <= 0) return;
  const { width: w, height: h } = ctx.canvas;
  const g = ctx.createRadialGradient(
    w / 2,
    h / 2,
    Math.min(w, h) * 0.25,
    w / 2,
    h / 2,
    Math.max(w, h) * 0.72,
  );
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${clamp(amount / 100, 0, 0.85)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function framePx(weight: FrameWeight, size: number): number {
  if (weight === 'none') return 0;
  const base = Math.max(size * 0.01, 2);
  if (weight === 'thin') return Math.round(base);
  if (weight === 'medium') return Math.round(base * 2.2);
  return Math.round(base * 3.6);
}

function loadPresets(): SavedPreset[] {
  try {
    const raw = localStorage.getItem(PRESET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedPreset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePresets(list: SavedPreset[]) {
  localStorage.setItem(PRESET_KEY, JSON.stringify(list));
}

type DragMode =
  | { kind: 'move'; ox: number; oy: number; start: Rect }
  | { kind: 'resize'; corner: 'tl' | 'tr' | 'bl' | 'br'; start: Rect }
  | {
      kind: 'overlay';
      target: 'text' | string;
      ox: number;
      oy: number;
    };

/**
 * Chat / media image editor — crop, adjust, effects, resize, text/stickers,
 * and frames. Exports a JPEG File via canvas with all edits baked in.
 */
export function ImageEditDialog({
  file,
  onCancel,
  onDone,
  doneLabel = 'Send',
}: {
  file: File;
  onCancel: () => void;
  onDone: (file: File) => void;
  doneLabel?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const uid = useId();
  const [workUrl, setWorkUrl] = useState(() => URL.createObjectURL(file));
  const workUrlRef = useRef(workUrl);
  workUrlRef.current = workUrl;
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [tab, setTab] = useState<TabId>('crop');
  const [aspectKey, setAspectKey] = useState<AspectKey>('free');
  const [effect, setEffect] = useState<EffectId>('original');
  const [adj, setAdj] = useState<AdjustState>(DEFAULT_ADJUST);
  const [crop, setCrop] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [busy, setBusy] = useState(false);

  const [lockAspect, setLockAspect] = useState(true);
  const [resizePreset, setResizePreset] = useState<ResizePreset>('original');
  const [outW, setOutW] = useState(0);
  const [outH, setOutH] = useState(0);

  const [textValue, setTextValue] = useState('');
  const [fontSize, setFontSize] = useState(36);
  const [textColor, setTextColor] = useState<TextColor>('white');
  const [textAnchor, setTextAnchor] = useState<TextAnchor>('center');
  const [textPos, setTextPos] = useState<OverlayPos>({ x: 0.5, y: 0.5 });
  const [stickers, setStickers] = useState<Sticker[]>([]);

  const [frameWeight, setFrameWeight] = useState<FrameWeight>('none');
  const [frameColor, setFrameColor] = useState<FrameColor>('chrome');

  const [presets, setPresets] = useState<SavedPreset[]>(() => loadPresets());
  const [presetName, setPresetName] = useState('');
  const [aiLevels, setAiLevels] = useState(false);

  const dragRef = useRef<DragMode | null>(null);
  const liveRef = useRef<HTMLDivElement | null>(null);

  const aspect = ASPECTS.find((a) => a.key === aspectKey)?.value ?? null;
  const display = useMemo(
    () => fitContain(natural.w || 1, natural.h || 1, box.w, box.h),
    [natural.w, natural.h, box.w, box.h],
  );

  const combinedFilter = useMemo(
    () => buildCssFilter(effect, adj),
    [effect, adj],
  );

  const cropNatural = useMemo(() => {
    if (!natural.w || display.w <= 0) return { w: 0, h: 0 };
    const scaleX = natural.w / display.w;
    const scaleY = natural.h / display.h;
    return {
      w: Math.max(1, Math.round(crop.w * scaleX)),
      h: Math.max(1, Math.round(crop.h * scaleY)),
    };
  }, [natural, display, crop]);

  useEffect(() => {
    if (resizePreset !== 'original') return;
    if (cropNatural.w && cropNatural.h) {
      setOutW(cropNatural.w);
      setOutH(cropNatural.h);
    }
  }, [cropNatural.w, cropNatural.h, resizePreset]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();

    // Light-dismiss fallback when closedby is unsupported
    let onPointerDown: ((e: PointerEvent) => void) | undefined;
    let onPointerUp: ((e: PointerEvent) => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      onPointerDown = (e) => {
        pressedOutside = outside(e);
      };
      onPointerUp = (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
    }

    return () => {
      if (onPointerDown)
        dialog.removeEventListener('pointerdown', onPointerDown);
      if (onPointerUp) dialog.removeEventListener('pointerup', onPointerUp);
      URL.revokeObjectURL(workUrlRef.current);
    };
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      setBox({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (display.w <= 0) return;
    setCrop(initialCrop(display, aspect));
  }, [display.w, display.h, display.x, display.y, aspect, natural.w, natural.h]);

  // Sync tab when find-in-page reveals a hidden="until-found" panel
  useEffect(() => {
    const root = dialogRef.current;
    if (!root) return;
    const onBeforeMatch = (e: Event) => {
      const el = e.target as HTMLElement | null;
      const id = el?.id?.replace(`${uid}-panel-`, '') as TabId | undefined;
      if (id && TABS.some((t) => t.id === id)) selectTab(id);
    };
    root.addEventListener('beforematch', onBeforeMatch);
    return () => root.removeEventListener('beforematch', onBeforeMatch);
  }, [uid]);

  const setAdjField = <K extends keyof AdjustState>(key: K, value: AdjustState[K]) => {
    setAdj((prev) => ({ ...prev, [key]: value }));
  };

  const announce = (msg: string) => {
    const el = liveRef.current;
    if (!el) return;
    el.textContent = msg;
    window.setTimeout(() => {
      if (el.textContent === msg) el.textContent = '';
    }, 1000);
  };

  const clampCrop = useCallback(
    (next: Rect): Rect => {
      let { x, y, w, h } = next;
      const min = 40;
      w = Math.max(min, w);
      h = Math.max(min, h);
      if (aspect) {
        if (w / h > aspect) w = h * aspect;
        else h = w / aspect;
      }
      w = Math.min(w, display.w);
      h = Math.min(h, display.h);
      x = clamp(x, display.x, display.x + display.w - w);
      y = clamp(y, display.y, display.y + display.h - h);
      return { x, y, w, h };
    },
    [aspect, display],
  );

  const applyBake = async (kind: 'rotate90' | 'flipH' | 'flipV') => {
    setBusy(true);
    try {
      const next = await bakeTransform(workUrl, kind);
      URL.revokeObjectURL(workUrl);
      setWorkUrl(next.url);
      setNatural({ w: next.w, h: next.h });
      setResizePreset('original');
    } catch {
      /* keep current */
    } finally {
      setBusy(false);
    }
  };

  const selectTab = (id: TabId) => {
    setTab(id);
    const btn = tablistRef.current?.querySelector<HTMLElement>(
      `[data-tab="${id}"]`,
    );
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const onTabKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const ids = TABS.map((t) => t.id);
    const i = ids.indexOf(tab);
    if (i < 0) return;
    let next = i;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      next = (i + 1) % ids.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      next = (i - 1 + ids.length) % ids.length;
    } else if (e.key === 'Home') {
      e.preventDefault();
      next = 0;
    } else if (e.key === 'End') {
      e.preventDefault();
      next = ids.length - 1;
    } else {
      return;
    }
    const id = ids[next]!;
    selectTab(id);
    tablistRef.current
      ?.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)
      ?.focus();
  };

  const onPointerDown = (
    e: ReactPointerEvent,
    mode: 'move' | 'resize',
    corner?: 'tl' | 'tr' | 'bl' | 'br',
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (mode === 'move') {
      dragRef.current = {
        kind: 'move',
        ox: e.clientX - crop.x,
        oy: e.clientY - crop.y,
        start: crop,
      };
    } else if (corner) {
      dragRef.current = { kind: 'resize', corner, start: crop };
    }
  };

  const onOverlayPointerDown = (
    e: ReactPointerEvent,
    target: 'text' | string,
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    dragRef.current = {
      kind: 'overlay',
      target,
      ox: e.clientX - rect.left - rect.width / 2,
      oy: e.clientY - rect.top - rect.height / 2,
    };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.kind === 'overlay') {
      const nx = clamp((e.clientX - drag.ox - crop.x) / crop.w, 0.05, 0.95);
      const ny = clamp((e.clientY - drag.oy - crop.y) / crop.h, 0.05, 0.95);
      if (drag.target === 'text') {
        setTextAnchor('custom');
        setTextPos({ x: nx, y: ny });
      } else {
        setStickers((list) =>
          list.map((s) =>
            s.id === drag.target ? { ...s, pos: { x: nx, y: ny } } : s,
          ),
        );
      }
      return;
    }

    if (drag.kind === 'move') {
      setCrop(
        clampCrop({
          ...drag.start,
          x: e.clientX - drag.ox,
          y: e.clientY - drag.oy,
        }),
      );
      return;
    }
    const stage = stageRef.current?.getBoundingClientRect();
    if (!stage) return;
    const px = e.clientX - stage.left;
    const py = e.clientY - stage.top;
    const { start, corner } = drag;
    let x = start.x;
    let y = start.y;
    let w = start.w;
    let h = start.h;
    if (corner === 'br') {
      w = px - start.x;
      h = py - start.y;
    } else if (corner === 'bl') {
      w = start.x + start.w - px;
      h = py - start.y;
      x = px;
    } else if (corner === 'tr') {
      w = px - start.x;
      h = start.y + start.h - py;
      y = py;
    } else {
      w = start.x + start.w - px;
      h = start.y + start.h - py;
      x = px;
      y = py;
    }
    setCrop(clampCrop({ x, y, w, h }));
  };

  const onPointerUp = () => {
    const drag = dragRef.current;
    if (drag?.kind === 'overlay') {
      announce(drag.target === 'text' ? 'Text moved' : 'Sticker moved');
    }
    dragRef.current = null;
  };

  const applyResizePreset = (preset: ResizePreset) => {
    setResizePreset(preset);
    const srcW = cropNatural.w || natural.w;
    const srcH = cropNatural.h || natural.h;
    if (!srcW || !srcH) return;
    if (preset === 'original') {
      setOutW(srcW);
      setOutH(srcH);
      return;
    }
    const long = Number(preset);
    if (srcW >= srcH) {
      setOutW(long);
      setOutH(Math.max(1, Math.round((long * srcH) / srcW)));
    } else {
      setOutH(long);
      setOutW(Math.max(1, Math.round((long * srcW) / srcH)));
    }
  };

  const onWidthChange = (w: number) => {
    setResizePreset('original');
    setOutW(w);
    if (lockAspect && cropNatural.w) {
      setOutH(Math.max(1, Math.round((w * cropNatural.h) / cropNatural.w)));
    }
  };

  const onHeightChange = (h: number) => {
    setResizePreset('original');
    setOutH(h);
    if (lockAspect && cropNatural.h) {
      setOutW(Math.max(1, Math.round((h * cropNatural.w) / cropNatural.h)));
    }
  };

  const setTextPosition = (anchor: TextAnchor) => {
    setTextAnchor(anchor);
    if (anchor === 'center') setTextPos({ x: 0.5, y: 0.5 });
    else if (anchor === 'top') setTextPos({ x: 0.5, y: 0.12 });
    else if (anchor === 'bottom') setTextPos({ x: 0.5, y: 0.88 });
  };

  const addSticker = (emoji: string) => {
    setStickers((list) => [
      ...list,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        emoji,
        pos: { x: 0.5, y: 0.5 },
      },
    ]);
  };

  const runAiEnhance = () => {
    // Practical approx (not ML): histogram stretch on export + preview bumps
    setAiLevels(true);
    setAdj((prev) => ({
      ...prev,
      contrast: clamp(Math.max(prev.contrast, 118), 60, 160),
      brightness: clamp(Math.max(prev.brightness, 104), 60, 140),
      saturate: clamp(Math.max(prev.saturate, 108), 0, 200),
      shadows: clamp(Math.max(prev.shadows, 10), -100, 100),
      highlights: clamp(Math.min(prev.highlights, -6), -100, 100),
    }));
    announce('AI Enhance applied');
  };

  const resetLooks = () => {
    setAdj(DEFAULT_ADJUST);
    setEffect('original');
    setAspectKey('free');
    setTextValue('');
    setStickers([]);
    setFrameWeight('none');
    setResizePreset('original');
    setTextAnchor('center');
    setTextPos({ x: 0.5, y: 0.5 });
    setAiLevels(false);
  };

  const saveCurrentPreset = () => {
    const name = presetName.trim() || `Preset ${presets.length + 1}`;
    const next: SavedPreset = { name, effect, ...adj };
    const list = [...presets.filter((p) => p.name !== name), next];
    setPresets(list);
    savePresets(list);
    setPresetName('');
    announce(`Saved preset ${name}`);
  };

  const loadPreset = (p: SavedPreset) => {
    setEffect(p.effect);
    setAdj({
      brightness: p.brightness,
      contrast: p.contrast,
      saturate: p.saturate,
      exposure: p.exposure,
      highlights: p.highlights,
      shadows: p.shadows,
      temperature: p.temperature,
      tint: p.tint,
      sharpness: p.sharpness,
      blur: p.blur,
      vignette: p.vignette,
      hue: p.hue,
      lightness: p.lightness,
    });
  };

  const deletePreset = (name: string) => {
    const list = presets.filter((p) => p.name !== name);
    setPresets(list);
    savePresets(list);
  };

  const exportEdited = async () => {
    const img = imgRef.current;
    if (!img || !natural.w || display.w <= 0) {
      onDone(file);
      return;
    }
    setBusy(true);
    try {
      const scaleX = natural.w / display.w;
      const scaleY = natural.h / display.h;
      const sx = (crop.x - display.x) * scaleX;
      const sy = (crop.y - display.y) * scaleY;
      const sw = crop.w * scaleX;
      const sh = crop.h * scaleY;

      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(sw));
      out.height = Math.max(1, Math.round(sh));
      const ctx = out.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        onDone(file);
        return;
      }

      // Bake CSS-capable filters first (blur must be in this pass)
      const exportAdj = { ...adj, blur: adj.blur };
      ctx.filter = buildCssFilter(effect, exportAdj);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, out.width, out.height);
      ctx.filter = 'none';

      const imageData = ctx.getImageData(0, 0, out.width, out.height);
      applyHighlightShadow(imageData, adj.highlights, adj.shadows);
      applySharpen(imageData, adj.sharpness);
      if (aiLevels) applyAutoLevels(imageData);
      ctx.putImageData(imageData, 0, 0);

      applyVignette(ctx, adj.vignette);

      // Text
      if (textValue.trim()) {
        const tx = textPos.x * out.width;
        const ty = textPos.y * out.height;
        const size = Math.max(
          12,
          Math.round(fontSize * (out.width / Math.max(crop.w, 1))),
        );
        ctx.font = `700 ${size}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2, size / 14);
        ctx.strokeStyle = textColor === 'black' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)';
        ctx.fillStyle = TEXT_COLORS[textColor];
        ctx.strokeText(textValue, tx, ty);
        ctx.fillText(textValue, tx, ty);
      }

      // Stickers
      for (const s of stickers) {
        const size = Math.max(24, Math.round(out.width * 0.12));
        ctx.font = `${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.emoji, s.pos.x * out.width, s.pos.y * out.height);
      }

      // Frame
      const border = framePx(frameWeight, Math.min(out.width, out.height));
      if (border > 0) {
        ctx.strokeStyle = FRAME_COLORS[frameColor];
        ctx.lineWidth = border;
        ctx.strokeRect(
          border / 2,
          border / 2,
          out.width - border,
          out.height - border,
        );
      }

      // Resize
      let finalCanvas = out;
      const targetW = Math.max(1, Math.round(outW || out.width));
      const targetH = Math.max(1, Math.round(outH || out.height));
      if (targetW !== out.width || targetH !== out.height) {
        const resized = document.createElement('canvas');
        resized.width = targetW;
        resized.height = targetH;
        const rctx = resized.getContext('2d');
        if (rctx) {
          rctx.imageSmoothingEnabled = true;
          rctx.imageSmoothingQuality = 'high';
          rctx.drawImage(out, 0, 0, targetW, targetH);
          finalCanvas = resized;
        }
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        finalCanvas.toBlob(resolve, 'image/jpeg', 0.92),
      );
      if (!blob) {
        onDone(file);
        return;
      }
      const name = file.name.replace(/\.\w+$/, '') || 'photo';
      onDone(new File([blob], `${name}-edit.jpg`, { type: 'image/jpeg' }));
    } catch {
      onDone(file);
    } finally {
      setBusy(false);
    }
  };

  const vignetteOverlay =
    adj.vignette > 0
      ? `radial-gradient(circle at center, transparent 35%, rgba(0,0,0,${
          adj.vignette / 140
        }) 100%)`
      : undefined;

  const showCropUi = tab === 'crop';
  const showOverlays = tab === 'text' || Boolean(textValue) || stickers.length > 0;

  return (
    <dialog
      ref={dialogRef}
      className="img-edit-dialog"
      closedby="any"
      aria-labelledby={`${uid}-title`}
      onClose={onCancel}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <div className="img-edit-bar">
        <h1 id={`${uid}-title`}>Edit photo</h1>
        <div className="img-edit-bar-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void exportEdited()}
          >
            {busy ? 'Saving…' : doneLabel}
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="img-edit-stage"
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img
          ref={imgRef}
          src={workUrl}
          alt=""
          className="img-edit-source"
          style={{
            left: display.x,
            top: display.y,
            width: display.w,
            height: display.h,
            filter: combinedFilter,
          }}
          onLoad={(e) => {
            const el = e.currentTarget;
            setNatural({ w: el.naturalWidth, h: el.naturalHeight });
          }}
          draggable={false}
        />
        {vignetteOverlay ? (
          <div
            className="img-edit-vignette"
            style={{
              left: crop.x,
              top: crop.y,
              width: crop.w,
              height: crop.h,
              background: vignetteOverlay,
            }}
            aria-hidden="true"
          />
        ) : null}
        <div
          className={`img-edit-crop${showCropUi ? '' : ' img-edit-crop--passive'}`}
          style={{
            left: crop.x,
            top: crop.y,
            width: crop.w,
            height: crop.h,
          }}
          onPointerDown={
            showCropUi ? (e) => onPointerDown(e, 'move') : undefined
          }
        >
          {showCropUi
            ? (['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
                <span
                  key={corner}
                  className={`img-edit-handle img-edit-handle--${corner}`}
                  onPointerDown={(e) => onPointerDown(e, 'resize', corner)}
                />
              ))
            : null}
          {showOverlays && textValue ? (
            <button
              type="button"
              className="img-edit-overlay img-edit-overlay--text"
              style={{
                left: `${textPos.x * 100}%`,
                top: `${textPos.y * 100}%`,
                color: TEXT_COLORS[textColor],
                fontSize: `${Math.max(12, fontSize * (crop.w / 400))}px`,
              }}
              aria-label="Text overlay handle. Drag or use position buttons."
              onPointerDown={(e) => onOverlayPointerDown(e, 'text')}
            >
              {textValue}
            </button>
          ) : null}
          {showOverlays
            ? stickers.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="img-edit-overlay img-edit-overlay--sticker"
                  style={{
                    left: `${s.pos.x * 100}%`,
                    top: `${s.pos.y * 100}%`,
                  }}
                  aria-label={`${s.emoji} sticker handle. Drag to move.`}
                  onPointerDown={(e) => onOverlayPointerDown(e, s.id)}
                  onDoubleClick={() =>
                    setStickers((list) => list.filter((x) => x.id !== s.id))
                  }
                >
                  {s.emoji}
                </button>
              ))
            : null}
          {frameWeight !== 'none' ? (
            <div
              className="img-edit-frame-preview"
              style={{
                boxShadow: `inset 0 0 0 ${
                  frameWeight === 'thin' ? 3 : frameWeight === 'medium' ? 6 : 10
                }px ${FRAME_COLORS[frameColor]}`,
              }}
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>

      <div className="img-edit-tools">
        <div
          ref={tablistRef}
          className="img-edit-tabs"
          role="tablist"
          aria-label="Editor tools"
          onKeyDown={onTabKeyDown}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-tab={t.id}
              id={`${uid}-tab-${t.id}`}
              className="img-edit-tab"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => selectTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="img-edit-panels">
        {/* Crop */}
        <div
          role="tabpanel"
          id={`${uid}-panel-crop`}
          aria-labelledby={`${uid}-tab-crop`}
          className="img-edit-panel"
          {...(tab === 'crop'
            ? { tabIndex: 0 }
            : { hidden: 'until-found' as const })}
        >
          <div className="img-edit-panel-inner">
            <div className="img-edit-row" role="group" aria-label="Aspect ratio">
              {ASPECTS.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  className={`img-edit-chip${aspectKey === a.key ? ' active' : ''}`}
                  aria-pressed={aspectKey === a.key}
                  onClick={() => setAspectKey(a.key)}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <div className="img-edit-row" role="group" aria-label="Transform">
              <button
                type="button"
                className="img-edit-chip"
                disabled={busy}
                onClick={() => void applyBake('rotate90')}
              >
                Rotate
              </button>
              <button
                type="button"
                className="img-edit-chip"
                disabled={busy}
                onClick={() => void applyBake('flipH')}
              >
                Flip H
              </button>
              <button
                type="button"
                className="img-edit-chip"
                disabled={busy}
                onClick={() => void applyBake('flipV')}
              >
                Flip V
              </button>
              <button type="button" className="img-edit-chip" onClick={resetLooks}>
                Reset looks
              </button>
            </div>
          </div>
        </div>

        {/* Adjust */}
        <div
          role="tabpanel"
          id={`${uid}-panel-adjust`}
          aria-labelledby={`${uid}-tab-adjust`}
          className="img-edit-panel"
          {...(tab === 'adjust'
            ? { tabIndex: 0 }
            : { hidden: 'until-found' as const })}
        >
          <div className="img-edit-panel-inner">
            <div className="img-edit-row">
              <button
                type="button"
                className="img-edit-chip img-edit-chip--accent"
                onClick={runAiEnhance}
              >
                AI Enhance
              </button>
            </div>
            <div className="img-edit-sliders img-edit-sliders--dense">
              {(
                [
                  ['Brightness', 'brightness', 60, 140],
                  ['Contrast', 'contrast', 60, 160],
                  ['Saturation', 'saturate', 0, 200],
                  ['Exposure', 'exposure', -100, 100],
                  ['Highlights', 'highlights', -100, 100],
                  ['Shadows', 'shadows', -100, 100],
                  ['Temperature', 'temperature', -100, 100],
                  ['Tint', 'tint', -100, 100],
                  ['Sharpness', 'sharpness', 0, 100],
                  ['Blur', 'blur', 0, 100],
                  ['Vignette', 'vignette', 0, 100],
                  ['Hue', 'hue', -180, 180],
                  ['Lightness', 'lightness', 50, 150],
                ] as const
              ).map(([label, key, min, max]) => (
                <label key={key}>
                  {label}
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={adj[key]}
                    onChange={(e) =>
                      setAdjField(key, Number(e.target.value))
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Effects */}
        <div
          role="tabpanel"
          id={`${uid}-panel-effects`}
          aria-labelledby={`${uid}-tab-effects`}
          className="img-edit-panel"
          {...(tab === 'effects'
            ? { tabIndex: 0 }
            : { hidden: 'until-found' as const })}
        >
          <div className="img-edit-panel-inner">
            <div
              className="img-edit-row img-edit-effects"
              role="group"
              aria-label="Filters"
            >
              {EFFECTS.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  className={`img-edit-effect${effect === fx.id ? ' active' : ''}`}
                  aria-pressed={effect === fx.id}
                  onClick={() => setEffect(fx.id)}
                >
                  <span
                    className="img-edit-effect-swatch"
                    style={{
                      backgroundImage: `url(${workUrl})`,
                      filter: fx.filter === 'none' ? undefined : fx.filter,
                    }}
                  />
                  {fx.label}
                </button>
              ))}
            </div>
            <div className="img-edit-preset-row">
              <input
                type="text"
                className="img-edit-input"
                placeholder="Preset name"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                aria-label="Preset name"
              />
              <button
                type="button"
                className="img-edit-chip"
                onClick={saveCurrentPreset}
              >
                Save preset
              </button>
            </div>
            {presets.length > 0 ? (
              <div className="img-edit-row" role="list" aria-label="Saved presets">
                {presets.map((p) => (
                  <div key={p.name} className="img-edit-preset" role="listitem">
                    <button
                      type="button"
                      className="img-edit-chip"
                      onClick={() => loadPreset(p)}
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      className="img-edit-preset-del"
                      aria-label={`Delete preset ${p.name}`}
                      onClick={() => deletePreset(p.name)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="img-edit-hint">Save current looks as a named preset.</p>
            )}
            <div className="img-edit-row" role="group" aria-label="Coming soon">
              {COMING_SOON.map((label) => (
                <button
                  key={label}
                  type="button"
                  className="img-edit-chip img-edit-chip--soon"
                  disabled
                  title="Coming soon"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Resize */}
        <div
          role="tabpanel"
          id={`${uid}-panel-resize`}
          aria-labelledby={`${uid}-tab-resize`}
          className="img-edit-panel"
          {...(tab === 'resize'
            ? { tabIndex: 0 }
            : { hidden: 'until-found' as const })}
        >
          <div className="img-edit-panel-inner">
            <div className="img-edit-row" role="group" aria-label="Size presets">
              {(
                [
                  ['original', 'Original'],
                  ['1080', '1080'],
                  ['720', '720'],
                  ['512', '512'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`img-edit-chip${resizePreset === key ? ' active' : ''}`}
                  aria-pressed={resizePreset === key}
                  onClick={() => applyResizePreset(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="img-edit-resize-fields">
              <label>
                Width
                <input
                  type="number"
                  className="img-edit-input"
                  min={1}
                  max={8192}
                  value={outW || ''}
                  onChange={(e) => onWidthChange(Number(e.target.value) || 1)}
                />
              </label>
              <label>
                Height
                <input
                  type="number"
                  className="img-edit-input"
                  min={1}
                  max={8192}
                  value={outH || ''}
                  onChange={(e) => onHeightChange(Number(e.target.value) || 1)}
                />
              </label>
              <label className="img-edit-check">
                <input
                  type="checkbox"
                  checked={lockAspect}
                  onChange={(e) => setLockAspect(e.target.checked)}
                />
                Lock aspect
              </label>
            </div>
          </div>
        </div>

        {/* Text + stickers */}
        <div
          role="tabpanel"
          id={`${uid}-panel-text`}
          aria-labelledby={`${uid}-tab-text`}
          className="img-edit-panel"
          {...(tab === 'text'
            ? { tabIndex: 0 }
            : { hidden: 'until-found' as const })}
        >
          <div className="img-edit-panel-inner">
            <label className="img-edit-field">
              Overlay text
              <input
                type="text"
                className="img-edit-input"
                value={textValue}
                placeholder="Add a caption…"
                onChange={(e) => setTextValue(e.target.value)}
              />
            </label>
            <div className="img-edit-sliders">
              <label>
                Font size
                <input
                  type="range"
                  min={16}
                  max={96}
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                />
              </label>
            </div>
            <div className="img-edit-row" role="group" aria-label="Text color">
              {(['white', 'black', 'chrome'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`img-edit-chip${textColor === c ? ' active' : ''}`}
                  aria-pressed={textColor === c}
                  onClick={() => setTextColor(c)}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="img-edit-row" role="group" aria-label="Text position">
              {(['center', 'top', 'bottom'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`img-edit-chip${textAnchor === a ? ' active' : ''}`}
                  aria-pressed={textAnchor === a}
                  onClick={() => setTextPosition(a)}
                >
                  {a}
                </button>
              ))}
            </div>
            <p className="img-edit-hint">Drag text on the preview, or use position chips.</p>
            <div className="img-edit-row" role="group" aria-label="Stickers">
              {STICKER_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="img-edit-sticker-btn"
                  onClick={() => addSticker(emoji)}
                  aria-label={`Add ${emoji} sticker`}
                >
                  {emoji}
                </button>
              ))}
            </div>
            {stickers.length > 0 ? (
              <p className="img-edit-hint">Drag stickers to place. Double-click to remove.</p>
            ) : null}
          </div>
        </div>

        {/* Frames */}
        <div
          role="tabpanel"
          id={`${uid}-panel-frames`}
          aria-labelledby={`${uid}-tab-frames`}
          className="img-edit-panel"
          {...(tab === 'frames'
            ? { tabIndex: 0 }
            : { hidden: 'until-found' as const })}
        >
          <div className="img-edit-panel-inner">
            <div className="img-edit-row" role="group" aria-label="Border weight">
              {(['none', 'thin', 'medium', 'thick'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`img-edit-chip${frameWeight === w ? ' active' : ''}`}
                  aria-pressed={frameWeight === w}
                  onClick={() => setFrameWeight(w)}
                >
                  {w}
                </button>
              ))}
            </div>
            <div className="img-edit-row" role="group" aria-label="Border color">
              {(['chrome', 'white', 'black', 'gold'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`img-edit-chip img-edit-chip--swatch${
                    frameColor === c ? ' active' : ''
                  }`}
                  aria-pressed={frameColor === c}
                  disabled={frameWeight === 'none'}
                  onClick={() => setFrameColor(c)}
                  style={{ '--swatch': FRAME_COLORS[c] } as CSSProperties}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
        </div>
      </div>

      <div ref={liveRef} className="sr-only" aria-live="polite" />
    </dialog>
  );
}
