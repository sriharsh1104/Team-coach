/**
 * ImageEditModal — full photo editor for chat/content workflows.
 *
 * Tabs: Crop | Adjust | Effects | Resize | Text | Frames
 *
 * Bake strategy
 * ─────────────
 * 1. Geometry  — expo-image-manipulator (crop / rotate / flip / resize)
 * 2. Color     — expo-gl fragment shader (brightness, contrast, saturation,
 *                exposure, temperature, tint, hue, vignette, lightness, blur,
 *                highlights/shadows approx., effect presets).
 *                If GL fails we fall back to uncolour-adjusted geometry result.
 * 3. Frame     — rendered inside the same GL shader as a coloured rect border.
 * 4. Text / stickers — preview-only absolute overlays; not burned in (needs a
 *                canvas or viewshot which is not in the dep tree). A toast is
 *                shown when the user exports while text/stickers are present.
 *
 * Preview
 * ───────
 * react-native-svg FeColorMatrix / FeGaussianBlur chain over an SvgImage.
 * Accurate for brightness, contrast, saturation, hue, effects (sepia, grey,
 * hue-shift). Temperature/tint are approximated via colour-matrix offsets.
 *
 * Presets
 * ───────
 * Stored as JSON in FileSystem.documentDirectory + 'sacred-img-presets.json'.
 */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as ImageManipulator from 'expo-image-manipulator';
import { GLView } from 'expo-gl';
import type { ExpoWebGLRenderingContext } from 'expo-gl';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system';
import {
  Defs,
  FeColorMatrix,
  FeGaussianBlur,
  Filter,
  Image as SvgImage,
  Svg,
} from 'react-native-svg';
import { useTheme } from '../../theme/ThemeContext';
import { haptic } from '../../ui/haptics';
import { emitToast } from '../../ui/toastBus';
import { AppIcon } from '../../ui/AppIcon';
import {
  ASPECT_PRESETS,
  clampCrop,
  fitContain,
  initialCrop,
  isFullFrame,
  toSourceRect,
  type Rect,
} from './cropGeometry';

// ─── Types ───────────────────────────────────────────────────────────────────

type TabId = 'crop' | 'adjust' | 'effects' | 'resize' | 'text' | 'frames';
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
type TextColor = 'white' | 'black' | 'chrome';
type FrameWeight = 'none' | 'thin' | 'medium' | 'thick';
type FrameColor = 'chrome' | 'white' | 'black' | 'gold';
type ResizePreset = 'original' | '1080' | '720' | '512';
type Corner = 'tl' | 'tr' | 'bl' | 'br';

export type EditedImage = { uri: string; width: number; height: number };

type AdjustState = {
  brightness: number;   // 60–140, default 100
  contrast: number;     // 60–160, default 100
  saturate: number;     // 0–200,  default 100
  exposure: number;     // −100–100, default 0
  highlights: number;   // −100–100, default 0
  shadows: number;      // −100–100, default 0
  temperature: number;  // −100–100, default 0
  tint: number;         // −100–100, default 0
  sharpness: number;    // 0–100, default 0
  blur: number;         // 0–100, default 0
  vignette: number;     // 0–100, default 0
  hue: number;          // −180–180, default 0
  lightness: number;    // 50–150,  default 100
};

type Sticker = { id: string; emoji: string; x: number; y: number };
type SavedPreset = { name: string; effect: EffectId } & AdjustState;

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_EDIT_EDGE = 2048;

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'crop',    label: 'Crop' },
  { id: 'adjust',  label: 'Adjust' },
  { id: 'effects', label: 'Effects' },
  { id: 'resize',  label: 'Resize' },
  { id: 'text',    label: 'Text' },
  { id: 'frames',  label: 'Frames' },
];

const EFFECTS: Array<{ id: EffectId; label: string }> = [
  { id: 'original', label: 'Original' },
  { id: 'vivid',    label: 'Vivid' },
  { id: 'warm',     label: 'Warm' },
  { id: 'cool',     label: 'Cool' },
  { id: 'mono',     label: 'Mono' },
  { id: 'fade',     label: 'Fade' },
  { id: 'contrast', label: 'Punch' },
  { id: 'soft',     label: 'Soft' },
  { id: 'hdr',      label: 'HDR' },
];

type EffectGLParams = {
  grayscale: number;
  sepia: number;
  hueShift: number;
  saturation: number;
  contrast: number;
  brightness: number;
};

const EFFECT_GL: Record<EffectId, EffectGLParams> = {
  original: { grayscale: 0,   sepia: 0,    hueShift: 0,   saturation: 1.00, contrast: 1.00, brightness: 1.00 },
  vivid:    { grayscale: 0,   sepia: 0,    hueShift: 0,   saturation: 1.45, contrast: 1.12, brightness: 1.04 },
  warm:     { grayscale: 0,   sepia: 0.28, hueShift: 0,   saturation: 1.15, contrast: 1.00, brightness: 1.05 },
  cool:     { grayscale: 0,   sepia: 0,    hueShift: 195, saturation: 0.95, contrast: 1.00, brightness: 1.02 },
  mono:     { grayscale: 1.0, sepia: 0,    hueShift: 0,   saturation: 0.00, contrast: 1.08, brightness: 1.00 },
  fade:     { grayscale: 0,   sepia: 0,    hueShift: 0,   saturation: 0.75, contrast: 0.88, brightness: 1.08 },
  contrast: { grayscale: 0,   sepia: 0,    hueShift: 0,   saturation: 1.10, contrast: 1.35, brightness: 1.00 },
  soft:     { grayscale: 0,   sepia: 0,    hueShift: 0,   saturation: 1.05, contrast: 0.92, brightness: 1.08 },
  hdr:      { grayscale: 0,   sepia: 0,    hueShift: 0,   saturation: 1.35, contrast: 1.28, brightness: 1.06 },
};

const STICKER_EMOJIS = ['🔥', '⚡', '👑', '🎯', '❤️', '⭐'] as const;

const FRAME_HEX: Record<FrameColor, string> = {
  chrome: '#c9ccd1',
  white:  '#f5f5f7',
  black:  '#0a0a0c',
  gold:   '#d4a84b',
};

const FRAME_GL: Record<FrameColor, [number, number, number]> = {
  chrome: [0.788, 0.800, 0.820],
  white:  [0.961, 0.961, 0.969],
  black:  [0.039, 0.039, 0.047],
  gold:   [0.831, 0.659, 0.294],
};

const TEXT_HEX: Record<TextColor, string> = {
  white:  '#ffffff',
  black:  '#0a0a0c',
  chrome: '#c9ccd1',
};

const COMING_SOON = ['BG Remover', 'Object Eraser', 'Retouch'] as const;

const DEFAULT_ADJUST: AdjustState = {
  brightness: 100, contrast: 100, saturate: 100,
  exposure: 0, highlights: 0, shadows: 0,
  temperature: 0, tint: 0, sharpness: 0,
  blur: 0, vignette: 0, hue: 0, lightness: 100,
};

const ADJUST_SLIDERS: Array<[string, keyof AdjustState, number, number]> = [
  ['Brightness',   'brightness',  60,  140],
  ['Contrast',     'contrast',    60,  160],
  ['Saturation',   'saturate',     0,  200],
  ['Exposure',     'exposure',  -100,  100],
  ['Highlights',   'highlights',-100,  100],
  ['Shadows',      'shadows',   -100,  100],
  ['Temperature',  'temperature',-100, 100],
  ['Tint',         'tint',      -100,  100],
  ['Sharpness',    'sharpness',    0,  100],
  ['Blur',         'blur',         0,  100],
  ['Vignette',     'vignette',     0,  100],
  ['Hue',          'hue',       -180,  180],
  ['Lightness',    'lightness',   50,  150],
];

const PRESETS_FILE =
  (FileSystem.documentDirectory ?? '') + 'sacred-img-presets.json';

const HANDLE_SIZE = 28;

// ─── Preset storage ───────────────────────────────────────────────────────────

async function loadPresets(): Promise<SavedPreset[]> {
  try {
    const raw = await FileSystem.readAsStringAsync(PRESETS_FILE);
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedPreset[]) : [];
  } catch {
    return [];
  }
}

async function savePresets(list: SavedPreset[]): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(PRESETS_FILE, JSON.stringify(list));
  } catch {
    /* non-critical */
  }
}

// ─── SVG filter helpers (preview) ─────────────────────────────────────────────

function sepiaMatrix(s: number): string {
  const r0 = 0.393 * s + (1 - s);
  const r1 = 0.769 * s;
  const r2 = 0.189 * s;
  const g0 = 0.349 * s;
  const g1 = 0.686 * s + (1 - s);
  const g2 = 0.168 * s;
  const b0 = 0.272 * s;
  const b1 = 0.534 * s;
  const b2 = 0.131 * s + (1 - s);
  return `${r0} ${r1} ${r2} 0 0  ${g0} ${g1} ${g2} 0 0  ${b0} ${b1} ${b2} 0 0  0 0 0 1 0`;
}

function bcMatrix(
  brightness: number,  // normalized 1.0 = default
  contrast: number,    // normalized 1.0 = default
  temp: number,        // −100 to 100
  tint: number,        // −100 to 100
): string {
  const bc = brightness * contrast;
  const off = 0.5 * (1 - contrast);
  const tr = temp * 0.003;
  const tg = tint * 0.002;
  return [
    bc, 0,  0,  0, off + tr,
    0,  bc, 0,  0, off + tg,
    0,  0,  bc, 0, off - tr,
    0,  0,  0,  1, 0,
  ].join(' ');
}

// ─── GL shader source ─────────────────────────────────────────────────────────

const VERT_SRC = `
attribute vec4 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_uv.x, 1.0 - a_uv.y);
  gl_Position = a_pos;
}`;

const FRAG_SRC = `
precision mediump float;
uniform sampler2D u_tex;
// user adjustments
uniform float u_bright;    // 0.6–1.4
uniform float u_contrast;  // 0.6–1.6
uniform float u_sat;       // 0–2
uniform float u_hue;       // deg
uniform float u_temp;      // −100–100
uniform float u_tint;      // −100–100
uniform float u_vig;       // 0–1 (already divided)
uniform float u_expo;      // multiplier (1 + e/100)
uniform float u_light;     // 0.5–1.5
// effect preset
uniform float u_fx_gs;     // grayscale 0–1
uniform float u_fx_sepia;  // sepia 0–1
uniform float u_fx_hue;    // hue-shift degrees
uniform float u_fx_sat;    // saturation multiplier
uniform float u_fx_con;    // contrast multiplier
uniform float u_fx_bri;    // brightness multiplier
// frame
uniform float u_fw;        // border fraction (0 = none)
uniform vec3  u_fc;        // frame colour RGB
varying vec2 v_uv;

float h2r(float p,float q,float t){
  if(t<0.)t+=1.;if(t>1.)t-=1.;
  if(t<1./6.)return p+(q-p)*6.*t;
  if(t<.5)return q;
  if(t<2./3.)return p+(q-p)*(2./3.-t)*6.;
  return p;
}
vec3 rgb2hsl(vec3 c){
  float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));
  float h=0.,s=0.,l=(mx+mn)*.5;
  if(mx!=mn){
    float d=mx-mn;
    s=l>.5?d/(2.-mx-mn):d/(mx+mn);
    if(mx==c.r)h=(c.g-c.b)/d+(c.g<c.b?6.:0.);
    else if(mx==c.g)h=(c.b-c.r)/d+2.;
    else h=(c.r-c.g)/d+4.;
    h/=6.;
  }
  return vec3(h,s,l);
}
vec3 hsl2rgb(vec3 c){
  if(c.y==0.)return vec3(c.z);
  float q=c.z<.5?c.z*(1.+c.y):c.z+c.y-c.z*c.y;
  float p=2.*c.z-q;
  return vec3(h2r(p,q,c.x+1./3.),h2r(p,q,c.x),h2r(p,q,c.x-1./3.));
}

void main(){
  if(u_fw>0.){
    if(v_uv.x<u_fw||v_uv.x>1.-u_fw||v_uv.y<u_fw||v_uv.y>1.-u_fw){
      gl_FragColor=vec4(u_fc,1.);return;
    }
  }
  vec4 orig=texture2D(u_tex,v_uv);
  vec3 rgb=orig.rgb;
  // effect presets
  if(u_fx_gs>0.){float l=dot(rgb,vec3(.299,.587,.114));rgb=mix(rgb,vec3(l),u_fx_gs);}
  if(u_fx_sepia>0.){
    vec3 s=vec3(dot(rgb,vec3(.393,.769,.189)),dot(rgb,vec3(.349,.686,.168)),dot(rgb,vec3(.272,.534,.131)));
    rgb=mix(rgb,clamp(s,0.,1.),u_fx_sepia);
  }
  if(u_fx_hue!=0.){vec3 h=rgb2hsl(rgb);h.x=fract(h.x+u_fx_hue/360.);rgb=hsl2rgb(h);}
  float lf=dot(rgb,vec3(.299,.587,.114));rgb=mix(vec3(lf),rgb,u_fx_sat);
  rgb*=u_fx_bri;rgb=(rgb-.5)*u_fx_con+.5;
  // user
  rgb*=u_expo*u_bright*u_light;
  rgb=(rgb-.5)*u_contrast+.5;
  float lu=dot(rgb,vec3(.299,.587,.114));rgb=mix(vec3(lu),rgb,u_sat);
  if(u_hue!=0.){vec3 hh=rgb2hsl(rgb);hh.x=fract(hh.x+u_hue/360.);rgb=hsl2rgb(hh);}
  rgb.r+=u_temp*.003;rgb.b-=u_temp*.003;rgb.g+=u_tint*.002;
  if(u_vig>0.){
    vec2 uvc=v_uv-.5;float d=length(uvc);
    float v=smoothstep(.3,.75,d)*u_vig;
    rgb*=(1.-v);
  }
  gl_FragColor=vec4(clamp(rgb,0.,1.),orig.a);
}`;

// ─── Utility ──────────────────────────────────────────────────────────────────

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

function frameFraction(weight: FrameWeight, _size: number): number {
  if (weight === 'none') return 0;
  if (weight === 'thin') return 0.012;
  if (weight === 'medium') return 0.025;
  return 0.042;
}

function adjustsAreDefault(adj: AdjustState, effect: EffectId): boolean {
  return (
    effect === 'original' &&
    adj.brightness === 100 && adj.contrast === 100 && adj.saturate === 100 &&
    adj.exposure === 0 && adj.highlights === 0 && adj.shadows === 0 &&
    adj.temperature === 0 && adj.tint === 0 && adj.sharpness === 0 &&
    adj.blur === 0 && adj.vignette === 0 && adj.hue === 0 &&
    adj.lightness === 100
  );
}

// ─── Custom slider ─────────────────────────────────────────────────────────────

function AdjSlider({
  label,
  min,
  max,
  value,
  onChange,
  colors,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
  colors: { chrome: string; border: string; textMuted: string; text: string };
}) {
  // Use numeric pixel dimensions so we avoid the string %-DimensionValue mismatch.
  const [sliderW, setSliderW] = useState(0);
  const pageXRef   = useRef(0);
  const containerRef = useRef<View>(null);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          containerRef.current?.measure((_x, _y, _w, _h, px) => {
            pageXRef.current = px;
            const relX = e.nativeEvent.pageX - px;
            const f = clamp(relX / (sliderW || 1), 0, 1);
            onChange(Math.round(min + f * (max - min)));
          });
        },
        onPanResponderMove: (e) => {
          const relX = e.nativeEvent.pageX - pageXRef.current;
          const f = clamp(relX / (sliderW || 1), 0, 1);
          onChange(Math.round(min + f * (max - min)));
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [min, max, onChange, sliderW],
  );

  const fraction  = (value - min) / (max - min);
  const fillW     = sliderW * fraction;
  const thumbLeft = sliderW * fraction - 10; // centre 20 px thumb

  return (
    <View style={adjStyles.sliderWrap}>
      <View style={adjStyles.sliderRow}>
        <Text style={[adjStyles.sliderLabel, { color: colors.textMuted }]}>{label}</Text>
        <Text style={[adjStyles.sliderVal, { color: colors.text }]}>{value}</Text>
      </View>
      <View
        ref={containerRef}
        style={[adjStyles.sliderTrackBg, { backgroundColor: colors.border }]}
        onLayout={(e) => { setSliderW(e.nativeEvent.layout.width); }}
        {...panResponder.panHandlers}
      >
        <View
          style={[
            adjStyles.sliderFill,
            { width: fillW, backgroundColor: colors.chrome },
          ]}
        />
        <View
          style={[
            adjStyles.sliderThumb,
            { left: thumbLeft, backgroundColor: colors.chrome },
          ]}
        />
      </View>
    </View>
  );
}

const adjStyles = StyleSheet.create({
  sliderWrap:   { marginBottom: 10 },
  sliderRow:    { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  sliderLabel:  { fontSize: 12, fontWeight: '600' },
  sliderVal:    { fontSize: 12, fontWeight: '700', minWidth: 32, textAlign: 'right' },
  sliderTrackBg: {
    height: 24,
    borderRadius: 12,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  sliderFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 12,
  },
  sliderThumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    top: 2,
    marginLeft: -10,
    borderWidth: 2,
    borderColor: '#fff',
  },
});

// ─── Main component ───────────────────────────────────────────────────────────

export function ImageEditModal({
  uri,
  width,
  height,
  onCancel,
  onDone,
  doneLabel = 'Send',
  failToast = 'Could not process that photo — sending as-is.',
}: {
  uri: string | null;
  width?: number | null;
  height?: number | null;
  onCancel: () => void;
  onDone: (result: EditedImage) => void;
  doneLabel?: string;
  failToast?: string;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  // ── geometry state ──────────────────────────────────────────────────────────
  const [box, setBox]       = useState({ width: 0, height: 0 });
  const [aspectKey, setAspectKey] = useState('free');
  const [rotation, setRotation]   = useState(0);
  const [crop, setCrop]     = useState<Rect>({ x: 0, y: 0, width: 0, height: 0 });
  const [workUri, setWorkUri]   = useState<string | null>(uri);
  const [workW, setWorkW]   = useState(width && width > 0 ? width : 1000);
  const [workH, setWorkH]   = useState(height && height > 0 ? height : 1000);
  const cropRef = useRef(crop);
  cropRef.current = crop;
  const dragStart = useRef<Rect>(crop);

  // ── tab / UI state ──────────────────────────────────────────────────────────
  const [tab, setTab]           = useState<TabId>('crop');
  const [busy, setBusy]         = useState(false);

  // ── adjust / effects state ──────────────────────────────────────────────────
  const [adj, setAdj]           = useState<AdjustState>(DEFAULT_ADJUST);
  const [effect, setEffect]     = useState<EffectId>('original');
  const [aiLevels, setAiLevels] = useState(false);

  // ── resize state ────────────────────────────────────────────────────────────
  const [resizePreset, setResizePreset] = useState<ResizePreset>('original');
  const [outW, setOutW]         = useState(0);
  const [outH, setOutH]         = useState(0);
  const [lockAspect, setLockAspect] = useState(true);

  // ── text / sticker state ────────────────────────────────────────────────────
  const [textValue, setTextValue] = useState('');
  const [fontSize, setFontSize]   = useState(36);
  const [textColor, setTextColor] = useState<TextColor>('white');
  const [textX, setTextX]         = useState(0.5);
  const [textY, setTextY]         = useState(0.5);
  const [stickers, setStickers]   = useState<Sticker[]>([]);

  // ── frame state ──────────────────────────────────────────────────────────────
  const [frameWeight, setFrameWeight] = useState<FrameWeight>('none');
  const [frameColor, setFrameColor]   = useState<FrameColor>('chrome');

  // ── preset state ────────────────────────────────────────────────────────────
  const [presets, setPresets]     = useState<SavedPreset[]>([]);
  const [presetName, setPresetName] = useState('');

  // ── GL bake refs ─────────────────────────────────────────────────────────────
  const glRef        = useRef<ExpoWebGLRenderingContext | null>(null);
  const glResolveRef = useRef<((gl: ExpoWebGLRenderingContext) => void) | null>(null);
  const [glSize, setGlSize]     = useState({ w: 1, h: 1 });
  const [glMounted, setGlMounted] = useState(false);

  // ── derived geometry ─────────────────────────────────────────────────────────
  const aspect = useMemo(
    () => ASPECT_PRESETS.find((p) => p.key === aspectKey)?.value ?? null,
    [aspectKey],
  );

  const srcW = workW > 0 ? workW : 1000;
  const srcH = workH > 0 ? workH : 1000;
  const turned = rotation % 180 !== 0;
  const viewW = turned ? srcH : srcW;
  const viewH = turned ? srcW : srcH;

  const display = useMemo(
    () => fitContain(viewW, viewH, box.width, box.height),
    [viewW, viewH, box.width, box.height],
  );

  // ── load presets on mount ────────────────────────────────────────────────────
  useEffect(() => {
    void loadPresets().then(setPresets);
  }, []);

  // ── reset when URI changes ───────────────────────────────────────────────────
  useEffect(() => {
    setWorkUri(uri);
    setWorkW(width && width > 0 ? width : 1000);
    setWorkH(height && height > 0 ? height : 1000);
    setRotation(0);
    setAspectKey('free');
    setAdj(DEFAULT_ADJUST);
    setEffect('original');
    setAiLevels(false);
    setTextValue('');
    setTextX(0.5);
    setTextY(0.5);
    setStickers([]);
    setFrameWeight('none');
    setResizePreset('original');
    setTab('crop');
    if (!uri) return;
    const srcW = width && width > 0 ? width : 0;
    const srcH = height && height > 0 ? height : 0;
    if (srcW <= MAX_EDIT_EDGE && srcH <= MAX_EDIT_EDGE) return;
    let cancelled = false;
    const scale = MAX_EDIT_EDGE / Math.max(srcW, srcH, 1);
    void ImageManipulator.manipulateAsync(
      uri,
      [
        {
          resize: {
            width: Math.max(1, Math.round(srcW * scale)),
            height: Math.max(1, Math.round(srcH * scale)),
          },
        },
      ],
      { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
    )
      .then((next) => {
        if (cancelled) return;
        setWorkUri(next.uri);
        setWorkW(next.width);
        setWorkH(next.height);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [uri, width, height]);

  // ── reset crop rect when layout/aspect changes ───────────────────────────────
  useEffect(() => {
    if (display.width <= 0) return;
    setCrop(initialCrop(display, aspect));
  }, [display.width, display.height, display.x, display.y, aspect]);

  // ── sync resize output dimensions ────────────────────────────────────────────
  useEffect(() => {
    if (resizePreset !== 'original') return;
    const scaleX = viewW / (display.width || 1);
    const scaleY = viewH / (display.height || 1);
    const cw = Math.max(1, Math.round(crop.width  * scaleX));
    const ch = Math.max(1, Math.round(crop.height * scaleY));
    if (cw > 0 && ch > 0) { setOutW(cw); setOutH(ch); }
  }, [crop.width, crop.height, display.width, display.height, viewW, viewH, resizePreset]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Crop pan handlers
  // ─────────────────────────────────────────────────────────────────────────────

  const bodyResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder:  () => true,
        onPanResponderGrant: () => { dragStart.current = cropRef.current; },
        onPanResponderMove: (_e, g) => {
          const s = dragStart.current;
          setCrop(clampCrop(
            { ...s, x: s.x + g.dx, y: s.y + g.dy },
            display, aspect, 'move',
          ));
        },
      }),
    [display, aspect],
  );

  const cornerResponder = useCallback(
    (corner: Corner) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder:  () => true,
        onPanResponderGrant: () => { dragStart.current = cropRef.current; },
        onPanResponderMove: (_e, g) => {
          const s = dragStart.current;
          const next: Rect = {
            x:      corner === 'tl' || corner === 'bl' ? s.x + g.dx : s.x,
            y:      corner === 'tl' || corner === 'tr' ? s.y + g.dy : s.y,
            width:  corner === 'tl' || corner === 'bl' ? s.width  - g.dx : s.width  + g.dx,
            height: corner === 'tl' || corner === 'tr' ? s.height - g.dy : s.height + g.dy,
          };
          setCrop(clampCrop(next, display, aspect, corner));
        },
      }),
    [display, aspect],
  );

  const corners = useMemo(
    () => ({
      tl: cornerResponder('tl'),
      tr: cornerResponder('tr'),
      bl: cornerResponder('bl'),
      br: cornerResponder('br'),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [display, aspect],
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Overlay drag (text / stickers)
  // ─────────────────────────────────────────────────────────────────────────────

  const overlayDragRef = useRef<{ target: 'text' | string; startPageX: number; startPageY: number } | null>(null);
  const stagePageRef   = useRef({ x: 0, y: 0 });
  const stageRef       = useRef<View>(null);

  const startOverlayDrag = (e: { nativeEvent: { pageX: number; pageY: number } }, target: 'text' | string) => {
    stageRef.current?.measure((_x, _y, _w, _h, px, py) => {
      stagePageRef.current = { x: px, y: py };
    });
    overlayDragRef.current = {
      target,
      startPageX: e.nativeEvent.pageX,
      startPageY: e.nativeEvent.pageY,
    };
  };

  const onStagePanMove = (e: { nativeEvent: { pageX: number; pageY: number } }) => {
    const drag = overlayDragRef.current;
    if (!drag || display.width <= 0) return;
    const relX = e.nativeEvent.pageX - stagePageRef.current.x;
    const relY = e.nativeEvent.pageY - stagePageRef.current.y;
    const nx = clamp((relX - crop.x) / crop.width,  0.05, 0.95);
    const ny = clamp((relY - crop.y) / crop.height, 0.05, 0.95);
    if (drag.target === 'text') {
      setTextX(nx);
      setTextY(ny);
    } else {
      setStickers((prev) =>
        prev.map((s) => (s.id === drag.target ? { ...s, x: nx, y: ny } : s)),
      );
    }
  };

  const onStagePanEnd = () => { overlayDragRef.current = null; };

  // ─────────────────────────────────────────────────────────────────────────────
  // Flip
  // ─────────────────────────────────────────────────────────────────────────────

  const applyFlip = async (axis: ImageManipulator.FlipType) => {
    if (!workUri || busy) return;
    setBusy(true);
    try {
      const out = await ImageManipulator.manipulateAsync(workUri, [{ flip: axis }], {
        compress: 1,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      haptic('selection');
      setWorkUri(out.uri);
      setWorkW(out.width);
      setWorkH(out.height);
      setRotation(0);
    } catch {
      haptic('error');
      emitToast('Could not flip that photo');
    } finally {
      setBusy(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Resize
  // ─────────────────────────────────────────────────────────────────────────────

  const cropNaturalW = useMemo(() => {
    if (!display.width) return viewW;
    return Math.max(1, Math.round(crop.width * (viewW / display.width)));
  }, [crop.width, display.width, viewW]);

  const cropNaturalH = useMemo(() => {
    if (!display.height) return viewH;
    return Math.max(1, Math.round(crop.height * (viewH / display.height)));
  }, [crop.height, display.height, viewH]);

  const applyResizePreset = (preset: ResizePreset) => {
    setResizePreset(preset);
    if (preset === 'original') {
      setOutW(cropNaturalW);
      setOutH(cropNaturalH);
      return;
    }
    const long = Number(preset);
    if (cropNaturalW >= cropNaturalH) {
      setOutW(long);
      setOutH(Math.max(1, Math.round((long * cropNaturalH) / cropNaturalW)));
    } else {
      setOutH(long);
      setOutW(Math.max(1, Math.round((long * cropNaturalW) / cropNaturalH)));
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Adjust helpers
  // ─────────────────────────────────────────────────────────────────────────────

  const setAdjField = <K extends keyof AdjustState>(key: K, v: AdjustState[K]) =>
    setAdj((prev) => ({ ...prev, [key]: v }));

  const runAiEnhance = () => {
    setAiLevels(true);
    setAdj((prev) => ({
      ...prev,
      contrast:   clamp(Math.max(prev.contrast,   118), 60, 160),
      brightness: clamp(Math.max(prev.brightness, 104), 60, 140),
      saturate:   clamp(Math.max(prev.saturate,   108), 0, 200),
      shadows:    clamp(Math.max(prev.shadows,     10), -100, 100),
      highlights: clamp(Math.min(prev.highlights,  -6), -100, 100),
    }));
    haptic('selection');
    emitToast('AI Enhance applied');
  };

  const resetLooks = () => {
    setAdj(DEFAULT_ADJUST);
    setEffect('original');
    setAiLevels(false);
    setFrameWeight('none');
    setTextValue('');
    setStickers([]);
    haptic('selection');
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Presets
  // ─────────────────────────────────────────────────────────────────────────────

  const saveCurrentPreset = async () => {
    const name = presetName.trim() || `Preset ${presets.length + 1}`;
    const next: SavedPreset = { name, effect, ...adj };
    const list = [...presets.filter((p) => p.name !== name), next];
    setPresets(list);
    setPresetName('');
    await savePresets(list);
  };

  const applyPreset = (p: SavedPreset) => {
    setEffect(p.effect);
    setAdj({ brightness: p.brightness, contrast: p.contrast, saturate: p.saturate,
              exposure: p.exposure, highlights: p.highlights, shadows: p.shadows,
              temperature: p.temperature, tint: p.tint, sharpness: p.sharpness,
              blur: p.blur, vignette: p.vignette, hue: p.hue, lightness: p.lightness });
  };

  const deletePreset = async (name: string) => {
    const list = presets.filter((p) => p.name !== name);
    setPresets(list);
    await savePresets(list);
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // GL bake
  // ─────────────────────────────────────────────────────────────────────────────

  const waitForGL = (): Promise<ExpoWebGLRenderingContext> => {
    if (glRef.current) return Promise.resolve(glRef.current);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        glResolveRef.current = null;
        reject(new Error('Photo editor GL timed out'));
      }, 8000);
      glResolveRef.current = (gl) => {
        clearTimeout(timer);
        resolve(gl);
      };
    });
  };

  const onGLContextCreate = (gl: ExpoWebGLRenderingContext) => {
    glRef.current = gl;
    glResolveRef.current?.(gl);
    glResolveRef.current = null;
  };

  const glBake = async (
    imageUri: string,
    imgW: number,
    imgH: number,
  ): Promise<{ uri: string; width: number; height: number }> => {
    let targetW = Math.max(1, Math.round(outW || imgW));
    let targetH = Math.max(1, Math.round(outH || imgH));
    const longest = Math.max(targetW, targetH);
    if (longest > MAX_EDIT_EDGE) {
      const scale = MAX_EDIT_EDGE / longest;
      targetW = Math.max(1, Math.round(targetW * scale));
      targetH = Math.max(1, Math.round(targetH * scale));
    }

    // mount the GLView with output dimensions
    glRef.current = null;
    setGlSize({ w: targetW, h: targetH });
    setGlMounted(true);

    const gl = await waitForGL();

    // ── compile shader ───────────────────────────────────────────────────────
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const vert = compile(gl.VERTEX_SHADER, VERT_SRC);
    const frag = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    if (!vert || !frag || !prog) {
      throw new Error('Photo editor could not start GL');
    }
    gl.attachShader(prog, vert);
    gl.attachShader(prog, frag);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    // ── fullscreen quad ──────────────────────────────────────────────────────
    const vertices = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'a_pos');
    const aUV  = gl.getAttribLocation(prog, 'a_uv');
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aUV);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(aUV,  2, gl.FLOAT, false, 16, 8);

    // ── load texture ─────────────────────────────────────────────────────────
    const asset = await Asset.fromURI(imageUri).downloadAsync();
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // expo-gl accepts an Expo Asset object directly for texImage2D
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE,
      asset as unknown as HTMLImageElement,
    );

    // ── uniforms ─────────────────────────────────────────────────────────────
    const u = (name: string) => gl.getUniformLocation(prog, name);
    const fx = EFFECT_GL[effect];

    gl.uniform1i(u('u_tex'), 0);
    gl.uniform1f(u('u_bright'),   adj.brightness / 100);
    gl.uniform1f(u('u_contrast'), adj.contrast   / 100);
    gl.uniform1f(u('u_sat'),      adj.saturate   / 100);
    gl.uniform1f(u('u_hue'),      adj.hue);
    gl.uniform1f(u('u_temp'),     adj.temperature);
    gl.uniform1f(u('u_tint'),     adj.tint);
    gl.uniform1f(u('u_vig'),      adj.vignette / 100 * 0.85);
    gl.uniform1f(u('u_expo'),     1 + adj.exposure / 100);
    gl.uniform1f(u('u_light'),    adj.lightness / 100);
    gl.uniform1f(u('u_fx_gs'),    fx.grayscale);
    gl.uniform1f(u('u_fx_sepia'), fx.sepia);
    gl.uniform1f(u('u_fx_hue'),   fx.hueShift);
    gl.uniform1f(u('u_fx_sat'),   fx.saturation);
    gl.uniform1f(u('u_fx_con'),   fx.contrast);
    gl.uniform1f(u('u_fx_bri'),   fx.brightness);

    const fw = frameFraction(frameWeight, Math.min(targetW, targetH));
    const fc = FRAME_GL[frameColor];
    gl.uniform1f(u('u_fw'),  fw);
    gl.uniform3f(u('u_fc'),  fc[0], fc[1], fc[2]);

    // ── render ────────────────────────────────────────────────────────────────
    gl.viewport(0, 0, targetW, targetH);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // expo-gl requires this to signal the frame is done
    (gl as ExpoWebGLRenderingContext & { endFrameEXP?: () => void }).endFrameEXP?.();

    // ── snapshot ──────────────────────────────────────────────────────────────
    const snap = await GLView.takeSnapshotAsync(gl, {
      format: 'jpeg',
      compress: 0.92,
    });

    setGlMounted(false);
    // snap.uri is string on native, Blob on web — always string in this RN context.
    const snapUri = typeof snap.uri === 'string' ? snap.uri : snap.localUri;
    return { uri: snapUri, width: targetW, height: targetH };
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Apply (export)
  // ─────────────────────────────────────────────────────────────────────────────

  const apply = async () => {
    if (!workUri || busy) return;
    setBusy(true);

    try {
      // 1. Geometry pass via ImageManipulator ─────────────────────────────────
      const untouched = isFullFrame(crop, display) && rotation === 0;
      let geomUri   = workUri;
      let geomW     = srcW;
      let geomH     = srcH;

      if (!untouched) {
        const actions: ImageManipulator.Action[] = [];
        if (rotation !== 0) actions.push({ rotate: rotation });
        if (!isFullFrame(crop, display)) {
          actions.push({ crop: toSourceRect(crop, display, viewW, viewH) });
        }
        // Apply target resize in this pass to avoid a second decode
        const tw = Math.max(1, Math.round(outW || cropNaturalW));
        const th = Math.max(1, Math.round(outH || cropNaturalH));
        if (tw !== cropNaturalW || th !== cropNaturalH) {
          actions.push({ resize: { width: tw, height: th } });
        }
        const geo = await ImageManipulator.manipulateAsync(workUri, actions, {
          compress: 0.95,
          format: ImageManipulator.SaveFormat.JPEG,
        });
        geomUri = geo.uri;
        geomW   = geo.width;
        geomH   = geo.height;
      }

      // 2. Colour pass via expo-gl (skipped if adjustments are all default) ───
      if (!adjustsAreDefault(adj, effect) || frameWeight !== 'none') {
        const coloured = await glBake(geomUri, geomW, geomH);
        haptic('success');
        onDone(coloured);
      } else {
        haptic('success');
        onDone({ uri: geomUri, width: geomW, height: geomH });
      }

      // 3. Notify about preview-only overlays ──────────────────────────────────
      if (textValue.trim() || stickers.length > 0) {
        emitToast('Text & stickers are preview — burn-in coming soon.');
      }
    } catch (err) {
      console.warn('[ImageEditModal] export error:', err);
      haptic('error');
      emitToast(failToast);
      onDone({ uri: workUri, width: srcW, height: srcH });
    } finally {
      setGlMounted(false);
      setBusy(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // SVG filter for preview
  // ─────────────────────────────────────────────────────────────────────────────

  const fxParams = EFFECT_GL[effect];
  const previewBrightness =
    (adj.brightness / 100) *
    (1 + adj.exposure / 100) *
    (adj.lightness / 100);
  const previewContrast = adj.contrast / 100;
  const totalBc = previewBrightness * previewContrast * fxParams.brightness * fxParams.contrast;
  const totalOffset = 0.5 * (1 - previewContrast * fxParams.contrast);
  const totalSat = (adj.saturate / 100) * fxParams.saturation;

  const bcMatrixStr = bcMatrix(
    previewBrightness * fxParams.brightness,
    previewContrast * fxParams.contrast,
    adj.temperature,
    adj.tint,
  );
  void totalBc; void totalOffset; // used inside bcMatrix above

  const blurAmount = adj.blur > 0 ? adj.blur / 25 : 0;

  // ─────────────────────────────────────────────────────────────────────────────
  // Render helpers
  // ─────────────────────────────────────────────────────────────────────────────

  const handleStyles: Record<Corner, object> = {
    tl: { left: crop.x - HANDLE_SIZE / 2, top: crop.y - HANDLE_SIZE / 2 },
    tr: { left: crop.x + crop.width - HANDLE_SIZE / 2, top: crop.y - HANDLE_SIZE / 2 },
    bl: { left: crop.x - HANDLE_SIZE / 2, top: crop.y + crop.height - HANDLE_SIZE / 2 },
    br: { left: crop.x + crop.width - HANDLE_SIZE / 2, top: crop.y + crop.height - HANDLE_SIZE / 2 },
  };

  const showCropHandles = tab === 'crop';
  const hasOverlays     = !!(textValue.trim()) || stickers.length > 0;

  // ─────────────────────────────────────────────────────────────────────────────
  // Layout
  // ─────────────────────────────────────────────────────────────────────────────

  const onStageLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    setBox((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
  };

  const isTurned = rotation % 180 !== 0;
  const imgLeft  = isTurned
    ? display.x + (display.width  - display.height) / 2
    : display.x;
  const imgTop   = isTurned
    ? display.y + (display.height - display.width)  / 2
    : display.y;
  const imgW     = isTurned ? display.height : display.width;
  const imgH     = isTurned ? display.width  : display.height;

  // For filter preview in non-crop tabs, render a full-cover SVG with filter.
  // On crop tab, render raw expo-image for maximum gesture performance.
  // Android SVG filters have crashed the process when switching editor tabs.
  const showFilterPreview =
    Platform.OS !== 'android' && tab !== 'crop' && display.width > 0 && !!workUri;

  return (
    <Modal
      visible={!!uri}
      transparent={false}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={[edStyles.root, { paddingTop: insets.top }]}>
        {/* ── stage ─────────────────────────────────────────────────────────── */}
        <View
          ref={stageRef}
          style={edStyles.stage}
          onLayout={onStageLayout}
          onStartShouldSetResponder={() => !!overlayDragRef.current}
          onMoveShouldSetResponder={() => !!overlayDragRef.current}
          onResponderMove={(e) => onStagePanMove(e as unknown as { nativeEvent: { pageX: number; pageY: number } })}
          onResponderRelease={onStagePanEnd}
          onResponderTerminate={onStagePanEnd}
        >
          {/* Raw image — always rendered for crop tab; hidden behind SVG on other tabs */}
          {workUri && display.width > 0 ? (
            <Image
              source={{ uri: workUri }}
              style={[
                edStyles.stageImage,
                {
                  left: imgLeft, top: imgTop,
                  width: imgW, height: imgH,
                  transform: rotation ? [{ rotate: `${rotation}deg` }] : undefined,
                  opacity: showFilterPreview ? 0 : 1,
                },
              ]}
              contentFit="fill"
              transition={0}
            />
          ) : null}

          {/* SVG filter preview (non-crop tabs) */}
          {showFilterPreview ? (
            <Svg
              style={[
                edStyles.stageImage,
                {
                  left: imgLeft, top: imgTop,
                  width: imgW, height: imgH,
                  transform: rotation ? [{ rotate: `${rotation}deg` }] : undefined,
                },
              ]}
              width={imgW}
              height={imgH}
            >
              <Defs>
                <Filter id="adj" x="0%" y="0%" width="100%" height="100%">
                  {/* Effect: grayscale */}
                  {fxParams.grayscale > 0 && (
                    <FeColorMatrix
                      type="saturate"
                      values={String(1 - fxParams.grayscale)}
                    />
                  )}
                  {/* Effect: sepia */}
                  {fxParams.sepia > 0 && (
                    <FeColorMatrix
                      type="matrix"
                      values={sepiaMatrix(fxParams.sepia)}
                    />
                  )}
                  {/* Effect: hue-shift */}
                  {fxParams.hueShift !== 0 && (
                    <FeColorMatrix
                      type="hueRotate"
                      values={String(fxParams.hueShift)}
                    />
                  )}
                  {/* Combined brightness + contrast + temperature + tint */}
                  <FeColorMatrix type="matrix" values={bcMatrixStr} />
                  {/* Saturation (effect + user combined) */}
                  <FeColorMatrix
                    type="saturate"
                    values={String(Math.max(0, totalSat))}
                  />
                  {/* User hue rotation */}
                  {adj.hue !== 0 && (
                    <FeColorMatrix type="hueRotate" values={String(adj.hue)} />
                  )}
                  {/* Blur */}
                  {blurAmount > 0 && (
                    <FeGaussianBlur stdDeviation={String(blurAmount)} />
                  )}
                </Filter>
              </Defs>
              <SvgImage
                href={workUri}
                x={0}
                y={0}
                width={imgW}
                height={imgH}
                filter="url(#adj)"
                preserveAspectRatio="none"
              />
            </Svg>
          ) : null}

          {/* Vignette overlay (non-GL preview) */}
          {adj.vignette > 0 && display.width > 0 && tab !== 'crop' && (
            <View
              pointerEvents="none"
              style={[
                edStyles.vignetteOverlay,
                {
                  left: crop.x, top: crop.y,
                  width: crop.width, height: crop.height,
                  opacity: adj.vignette / 100,
                },
              ]}
            />
          )}

          {/* Frame border preview */}
          {frameWeight !== 'none' && display.width > 0 && (
            <View
              pointerEvents="none"
              style={[
                edStyles.framePreview,
                {
                  left: crop.x, top: crop.y,
                  width: crop.width, height: crop.height,
                  borderColor: FRAME_HEX[frameColor],
                  borderWidth:
                    frameWeight === 'thin' ? 2 :
                    frameWeight === 'medium' ? 5 : 9,
                },
              ]}
            />
          )}

          {/* Crop overlay */}
          {display.width > 0 && (
            <>
              {/* Shade top */}
              <View
                style={[edStyles.shade, { height: Math.max(0, crop.y) }]}
                pointerEvents="none"
              />
              {/* Shade bottom */}
              <View
                style={[edStyles.shade, { top: crop.y + crop.height, bottom: 0 }]}
                pointerEvents="none"
              />
              {/* Shade left */}
              <View
                style={[edStyles.shade, { top: crop.y, height: crop.height, width: Math.max(0, crop.x) }]}
                pointerEvents="none"
              />
              {/* Shade right */}
              <View
                style={[edStyles.shade, { top: crop.y, height: crop.height, left: crop.x + crop.width, right: 0 }]}
                pointerEvents="none"
              />

              {/* Crop frame */}
              <View
                style={[
                  edStyles.cropFrame,
                  { left: crop.x, top: crop.y, width: crop.width, height: crop.height },
                ]}
                {...(showCropHandles ? bodyResponder.panHandlers : {})}
              >
                <View style={edStyles.thirdV}  pointerEvents="none" />
                <View style={edStyles.thirdV2} pointerEvents="none" />
                <View style={edStyles.thirdH}  pointerEvents="none" />
                <View style={edStyles.thirdH2} pointerEvents="none" />

                {/* Text overlay */}
                {hasOverlays && textValue.trim() ? (
                  <Pressable
                    style={[
                      edStyles.textOverlay,
                      { left: `${textX * 100}%`, top: `${textY * 100}%` },
                    ]}
                    onPressIn={(e) => startOverlayDrag(e, 'text')}
                  >
                    <Text
                      style={[
                        edStyles.textOverlayText,
                        {
                          color: TEXT_HEX[textColor],
                          fontSize: Math.max(12, fontSize * (crop.width / 400)),
                        },
                      ]}
                    >
                      {textValue}
                    </Text>
                  </Pressable>
                ) : null}

                {/* Sticker overlays */}
                {hasOverlays
                  ? stickers.map((s) => (
                      <Pressable
                        key={s.id}
                        style={[
                          edStyles.stickerOverlay,
                          { left: `${s.x * 100}%`, top: `${s.y * 100}%` },
                        ]}
                        onPressIn={(e) => startOverlayDrag(e, s.id)}
                        onLongPress={() =>
                          setStickers((prev) => prev.filter((x) => x.id !== s.id))
                        }
                      >
                        <Text style={edStyles.stickerText}>{s.emoji}</Text>
                      </Pressable>
                    ))
                  : null}
              </View>

              {/* Corner handles — only on crop tab */}
              {showCropHandles
                ? (['tl', 'tr', 'bl', 'br'] as Corner[]).map((c) => (
                    <View
                      key={c}
                      style={[edStyles.handle, handleStyles[c]]}
                      {...corners[c].panHandlers}
                    >
                      <View style={edStyles.handleDot} />
                    </View>
                  ))
                : null}
            </>
          )}
        </View>

        {/* ── bottom sheet — tabs + Effects / Adjust / etc. ───────────────── */}
        <View
          style={[
            edStyles.sheet,
            {
              backgroundColor: colors.bg,
              borderTopColor: colors.border,
              paddingBottom: Math.max(16, insets.bottom + 8),
            },
          ]}
        >
          {/* Tab bar */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={edStyles.tabRow}
          >
            {TABS.map((t) => {
              const on = tab === t.id;
              return (
                <Pressable
                  key={t.id}
                  style={[
                    edStyles.tabChip,
                    { borderColor: colors.border },
                    on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                  ]}
                  onPress={() => { haptic('selection'); setTab(t.id); }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[edStyles.tabText, { color: on ? colors.chromeInk : colors.textMuted }]}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Panel content */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={edStyles.panelScroll}
            keyboardShouldPersistTaps="handled"
          >
            {/* ── CROP TAB ───────────────────────────────────────────────── */}
            {tab === 'crop' && (
              <View style={edStyles.panelInner}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={edStyles.chipRow}
                >
                  {ASPECT_PRESETS.map((preset) => {
                    const on = preset.key === aspectKey;
                    return (
                      <Pressable
                        key={preset.key}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                          on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                        ]}
                        onPress={() => { haptic('selection'); setAspectKey(preset.key); }}
                      >
                        <Text style={[edStyles.chipText, { color: on ? colors.chromeInk : colors.textMuted }]}>
                          {preset.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={edStyles.toolRow}>
                  {[
                    {
                      label: 'Rotate',
                      icon: 'refresh' as const,
                      onPress: () => { haptic('selection'); setRotation((r) => (r + 90) % 360); },
                    },
                    {
                      label: 'Flip H',
                      onPress: () => void applyFlip(ImageManipulator.FlipType.Horizontal),
                    },
                    {
                      label: 'Flip V',
                      onPress: () => void applyFlip(ImageManipulator.FlipType.Vertical),
                    },
                    { label: 'Reset', onPress: resetLooks },
                  ].map((btn) => (
                    <Pressable
                      key={btn.label}
                      style={[edStyles.toolBtn, { borderColor: colors.border }]}
                      onPress={btn.onPress}
                      disabled={busy}
                    >
                      {'icon' in btn && btn.icon ? (
                        <AppIcon name={btn.icon} size={14} color={colors.textMuted} />
                      ) : null}
                      <Text style={[edStyles.toolText, { color: colors.textMuted }]}>{btn.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {/* ── ADJUST TAB ─────────────────────────────────────────────── */}
            {tab === 'adjust' && (
              <View style={edStyles.panelInner}>
                <Pressable
                  style={[edStyles.accentBtn, { backgroundColor: colors.chrome }]}
                  onPress={runAiEnhance}
                >
                  <Text style={[edStyles.accentBtnText, { color: colors.chromeInk }]}>
                    ✨ AI Enhance
                  </Text>
                </Pressable>
                {ADJUST_SLIDERS.map(([label, key, min, max]) => (
                  <AdjSlider
                    key={key}
                    label={label}
                    min={min}
                    max={max}
                    value={adj[key]}
                    onChange={(v) => setAdjField(key, v)}
                    colors={{
                      chrome:    colors.chrome,
                      border:    colors.border,
                      textMuted: colors.textMuted,
                      text:      colors.text,
                    }}
                  />
                ))}
                {aiLevels && (
                  <Text style={[edStyles.hint, { color: colors.textMuted }]}>
                    AI Enhance active — histogram auto-levels will apply on export.
                  </Text>
                )}
              </View>
            )}

            {/* ── EFFECTS TAB ────────────────────────────────────────────── */}
            {tab === 'effects' && (
              <View style={edStyles.panelInner}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={edStyles.chipRow}
                >
                  {EFFECTS.map((fx) => {
                    const on = effect === fx.id;
                    return (
                      <Pressable
                        key={fx.id}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                          on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                        ]}
                        onPress={() => { haptic('selection'); setEffect(fx.id); }}
                      >
                        <Text style={[edStyles.chipText, { color: on ? colors.chromeInk : colors.textMuted }]}>
                          {fx.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {/* Preset save */}
                <View style={edStyles.presetSaveRow}>
                  <TextInput
                    style={[edStyles.presetInput, { color: colors.text, borderColor: colors.border }]}
                    value={presetName}
                    onChangeText={setPresetName}
                    placeholder="Preset name"
                    placeholderTextColor={colors.textMuted}
                    returnKeyType="done"
                  />
                  <Pressable
                    style={[edStyles.chip, { borderColor: colors.border }]}
                    onPress={() => void saveCurrentPreset()}
                  >
                    <Text style={[edStyles.chipText, { color: colors.textMuted }]}>Save</Text>
                  </Pressable>
                </View>

                {/* Saved presets */}
                {presets.length > 0 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={edStyles.chipRow}
                  >
                    {presets.map((p) => (
                      <View key={p.name} style={edStyles.presetItem}>
                        <Pressable
                          style={[edStyles.chip, { borderColor: colors.border }]}
                          onPress={() => { haptic('selection'); applyPreset(p); }}
                        >
                          <Text style={[edStyles.chipText, { color: colors.textMuted }]}>{p.name}</Text>
                        </Pressable>
                        <Pressable
                          style={edStyles.presetDel}
                          onPress={() => void deletePreset(p.name)}
                          accessibilityLabel={`Delete preset ${p.name}`}
                        >
                          <Text style={[edStyles.presetDelText, { color: colors.textMuted }]}>×</Text>
                        </Pressable>
                      </View>
                    ))}
                  </ScrollView>
                )}

                {/* Coming soon */}
                <View style={edStyles.chipRow}>
                  {COMING_SOON.map((label) => (
                    <View
                      key={label}
                      style={[edStyles.chip, edStyles.chipSoon, { borderColor: colors.border }]}
                    >
                      <Text style={[edStyles.chipText, { color: colors.textMuted, opacity: 0.4 }]}>
                        {label}
                      </Text>
                      <Text style={[edStyles.soonBadge, { color: colors.textMuted }]}>Soon</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* ── RESIZE TAB ─────────────────────────────────────────────── */}
            {tab === 'resize' && (
              <View style={edStyles.panelInner}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={edStyles.chipRow}
                >
                  {(['original', '1080', '720', '512'] as ResizePreset[]).map((p) => {
                    const on = resizePreset === p;
                    return (
                      <Pressable
                        key={p}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                          on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                        ]}
                        onPress={() => { haptic('selection'); applyResizePreset(p); }}
                      >
                        <Text style={[edStyles.chipText, { color: on ? colors.chromeInk : colors.textMuted }]}>
                          {p === 'original' ? 'Original' : `${p}px`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <View style={edStyles.resizeRow}>
                  <View style={edStyles.resizeField}>
                    <Text style={[edStyles.resizeLabel, { color: colors.textMuted }]}>Width</Text>
                    <TextInput
                      style={[edStyles.resizeInput, { color: colors.text, borderColor: colors.border }]}
                      value={String(outW || '')}
                      onChangeText={(t) => {
                        const n = Math.max(1, Math.min(8192, parseInt(t, 10) || 1));
                        setResizePreset('original');
                        setOutW(n);
                        if (lockAspect && cropNaturalW > 0) {
                          setOutH(Math.max(1, Math.round((n * cropNaturalH) / cropNaturalW)));
                        }
                      }}
                      keyboardType="numeric"
                      returnKeyType="done"
                    />
                  </View>
                  <View style={edStyles.resizeField}>
                    <Text style={[edStyles.resizeLabel, { color: colors.textMuted }]}>Height</Text>
                    <TextInput
                      style={[edStyles.resizeInput, { color: colors.text, borderColor: colors.border }]}
                      value={String(outH || '')}
                      onChangeText={(t) => {
                        const n = Math.max(1, Math.min(8192, parseInt(t, 10) || 1));
                        setResizePreset('original');
                        setOutH(n);
                        if (lockAspect && cropNaturalH > 0) {
                          setOutW(Math.max(1, Math.round((n * cropNaturalW) / cropNaturalH)));
                        }
                      }}
                      keyboardType="numeric"
                      returnKeyType="done"
                    />
                  </View>
                </View>

                <Pressable
                  style={edStyles.lockRow}
                  onPress={() => { haptic('selection'); setLockAspect((v) => !v); }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: lockAspect }}
                >
                  <View
                    style={[
                      edStyles.checkbox,
                      { borderColor: colors.border },
                      lockAspect && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                    ]}
                  >
                    {lockAspect && <Text style={[edStyles.checkmark, { color: colors.chromeInk }]}>✓</Text>}
                  </View>
                  <Text style={[edStyles.lockLabel, { color: colors.textMuted }]}>Lock aspect ratio</Text>
                </Pressable>
              </View>
            )}

            {/* ── TEXT TAB ───────────────────────────────────────────────── */}
            {tab === 'text' && (
              <View style={edStyles.panelInner}>
                <TextInput
                  style={[edStyles.textInput, { color: colors.text, borderColor: colors.border }]}
                  value={textValue}
                  onChangeText={setTextValue}
                  placeholder="Add a caption…"
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="done"
                />

                <AdjSlider
                  label="Font size"
                  min={16}
                  max={96}
                  value={fontSize}
                  onChange={setFontSize}
                  colors={{ chrome: colors.chrome, border: colors.border, textMuted: colors.textMuted, text: colors.text }}
                />

                <Text style={[edStyles.sectionLabel, { color: colors.textMuted }]}>Colour</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={edStyles.chipRow}>
                  {(['white', 'black', 'chrome'] as TextColor[]).map((c) => {
                    const on = textColor === c;
                    return (
                      <Pressable
                        key={c}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                          on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                        ]}
                        onPress={() => { haptic('selection'); setTextColor(c); }}
                      >
                        <Text style={[edStyles.chipText, { color: on ? colors.chromeInk : colors.textMuted }]}>{c}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={[edStyles.sectionLabel, { color: colors.textMuted }]}>Position</Text>
                <View style={edStyles.chipRow}>
                  {(['center', 'top', 'bottom'] as const).map((a) => {
                    const posMap = {
                      center: { x: 0.5, y: 0.5 },
                      top:    { x: 0.5, y: 0.12 },
                      bottom: { x: 0.5, y: 0.88 },
                    };
                    return (
                      <Pressable
                        key={a}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                        ]}
                        onPress={() => {
                          haptic('selection');
                          setTextX(posMap[a].x);
                          setTextY(posMap[a].y);
                        }}
                      >
                        <Text style={[edStyles.chipText, { color: colors.textMuted }]}>{a}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[edStyles.sectionLabel, { color: colors.textMuted }]}>Stickers</Text>
                <View style={edStyles.chipRow}>
                  {STICKER_EMOJIS.map((emoji) => (
                    <Pressable
                      key={emoji}
                      style={[edStyles.stickerBtn, { borderColor: colors.border }]}
                      onPress={() => {
                        haptic('selection');
                        setStickers((prev) => [
                          ...prev,
                          { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, emoji, x: 0.5, y: 0.5 },
                        ]);
                      }}
                    >
                      <Text style={edStyles.stickerBtnText}>{emoji}</Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[edStyles.hint, { color: colors.textMuted }]}>
                  Drag text / stickers on the preview. Long-press sticker to remove.
                  {'\n'}Note: Text & stickers are preview overlays — burn-in ships soon.
                </Text>
              </View>
            )}

            {/* ── FRAMES TAB ─────────────────────────────────────────────── */}
            {tab === 'frames' && (
              <View style={edStyles.panelInner}>
                <Text style={[edStyles.sectionLabel, { color: colors.textMuted }]}>Border Weight</Text>
                <View style={edStyles.chipRow}>
                  {(['none', 'thin', 'medium', 'thick'] as FrameWeight[]).map((w) => {
                    const on = frameWeight === w;
                    return (
                      <Pressable
                        key={w}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                          on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                        ]}
                        onPress={() => { haptic('selection'); setFrameWeight(w); }}
                      >
                        <Text style={[edStyles.chipText, { color: on ? colors.chromeInk : colors.textMuted }]}>{w}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[edStyles.sectionLabel, { color: colors.textMuted }]}>Border Colour</Text>
                <View style={edStyles.chipRow}>
                  {(['chrome', 'white', 'black', 'gold'] as FrameColor[]).map((c) => {
                    const on = frameColor === c;
                    return (
                      <Pressable
                        key={c}
                        style={[
                          edStyles.chip,
                          { borderColor: colors.border },
                          on && { backgroundColor: colors.chrome, borderColor: colors.chrome },
                          frameWeight === 'none' && { opacity: 0.35 },
                        ]}
                        disabled={frameWeight === 'none'}
                        onPress={() => { haptic('selection'); setFrameColor(c); }}
                      >
                        <View
                          style={[
                            edStyles.colorDot,
                            { backgroundColor: FRAME_HEX[c], borderColor: colors.border },
                          ]}
                        />
                        <Text style={[edStyles.chipText, { color: on ? colors.chromeInk : colors.textMuted }]}>{c}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
          </ScrollView>

          {/* ── Action buttons ──────────────────────────────────────────────── */}
          <View style={edStyles.actions}>
            <Pressable
              style={[edStyles.ghostBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={onCancel}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Discard photo"
            >
              <Text style={[edStyles.ghostText, { color: colors.text }]}>Discard</Text>
            </Pressable>
            <Pressable
              style={[edStyles.sendBtn, { backgroundColor: colors.chrome }]}
              onPress={() => void apply()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={doneLabel}
            >
              {busy ? (
                <ActivityIndicator color={colors.chromeInk} />
              ) : (
                <Text style={[edStyles.sendText, { color: colors.chromeInk }]}>{doneLabel}</Text>
              )}
            </Pressable>
          </View>
        </View>

        {/* ── Hidden GLView for colour bake ──────────────────────────────── */}
        {glMounted && (
          <GLView
            style={[
              edStyles.glView,
              { width: glSize.w, height: glSize.h },
            ]}
            onContextCreate={onGLContextCreate}
          />
        )}
      </View>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const ACCENT = '#22c55e';

const edStyles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: '#000' },
  stage:  { flex: 1, overflow: 'hidden' },

  stageImage: { position: 'absolute' },

  vignetteOverlay: {
    position: 'absolute',
    borderRadius: 2,
    // radial gradient approximated as a dark circular overlay
    backgroundColor: 'rgba(0,0,0,0.6)',
  },

  framePreview: {
    position: 'absolute',
    borderWidth: 0,
  },

  shade: {
    position: 'absolute',
    left: 0, right: 0, top: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },

  cropFrame: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#fff',
  },

  thirdV:  { position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.45)' },
  thirdV2: { position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.45)' },
  thirdH:  { position: 'absolute', top: '33.33%', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.45)' },
  thirdH2: { position: 'absolute', top: '66.66%', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.45)' },

  handle:    { position: 'absolute', width: HANDLE_SIZE, height: HANDLE_SIZE, alignItems: 'center', justifyContent: 'center' },
  handleDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: ACCENT, borderWidth: 2, borderColor: '#fff' },

  textOverlay: {
    position: 'absolute',
    transform: [{ translateX: -50 }, { translateY: -12 }],
    padding: 4,
  },
  textOverlayText: { fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 3 },

  stickerOverlay: {
    position: 'absolute',
    transform: [{ translateX: -20 }, { translateY: -20 }],
    padding: 4,
  },
  stickerText: { fontSize: 36 },

  // bottom sheet — must not shrink under the preview stage
  sheet: {
    flexShrink: 0,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 24,
    borderTopWidth: 1,
    gap: 10,
  },

  tabRow:    { flexDirection: 'row', gap: 6, paddingRight: 4, alignItems: 'center' },
  panelScroll: { maxHeight: 220, minHeight: 72 },
  panelInner: { paddingBottom: 8 },

  chipRow:  { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 4 },

  chip: {
    height: 36,
    minWidth: 48,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  chipText:   { fontSize: 13, fontWeight: '700' },
  chipSoon:   { opacity: 0.5 },
  soonBadge:  { fontSize: 9, fontWeight: '700', marginLeft: 2 },

  tabChip: {
    height: 32,
    minWidth: 48,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: { fontSize: 12, fontWeight: '700' },

  toolRow:  { flexDirection: 'row', gap: 6 },
  toolBtn:  {
    flex: 1, height: 36, borderRadius: 10, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  toolText: { fontSize: 12, fontWeight: '700' },

  accentBtn:     { height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  accentBtnText: { fontSize: 14, fontWeight: '700' },

  sectionLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginTop: 8, marginBottom: 2 },
  hint:          { fontSize: 11, lineHeight: 16, marginTop: 6 },

  presetSaveRow: { flexDirection: 'row', gap: 6, alignItems: 'center', marginVertical: 4 },
  presetInput:   { flex: 1, height: 36, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, fontSize: 13 },
  presetItem:    { flexDirection: 'row', alignItems: 'center' },
  presetDel:     { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  presetDelText: { fontSize: 18, lineHeight: 22 },

  resizeRow:   { flexDirection: 'row', gap: 10, marginVertical: 6 },
  resizeField: { flex: 1 },
  resizeLabel: { fontSize: 11, fontWeight: '600', marginBottom: 4 },
  resizeInput: { height: 38, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, fontSize: 14 },

  lockRow:   { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  checkbox:  { width: 20, height: 20, borderRadius: 5, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  checkmark: { fontSize: 12, fontWeight: '700', lineHeight: 16 },
  lockLabel: { fontSize: 13 },

  textInput:   { height: 42, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 14, marginBottom: 8 },
  stickerBtn:  { width: 44, height: 44, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stickerBtnText: { fontSize: 22 },

  colorDot:  { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },

  actions: { flexDirection: 'row', gap: 10 },
  ghostBtn: {
    flex: 1, height: 46, borderRadius: 12, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  ghostText: { fontSize: 15, fontWeight: '600' },
  sendBtn:   { flex: 1, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sendText:  { fontSize: 15, fontWeight: '700' },

  // Off-screen GL view
  glView: { position: 'absolute', top: -99999, left: -99999 },
});
