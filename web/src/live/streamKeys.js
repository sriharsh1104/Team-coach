export const LIVE_PLATFORMS = [
    {
        id: 'youtube',
        label: 'YouTube',
        defaultUrl: 'rtmps://a.rtmp.youtube.com:443/live2',
        urlHint: 'YouTube Stream URL (RTMPS)',
        keyHint: 'YouTube Stream Key',
    },
    {
        id: 'twitch',
        label: 'Twitch',
        defaultUrl: 'rtmps://live.twitch.tv/app',
        urlHint: 'Twitch Ingest URL',
        keyHint: 'Twitch Stream Key',
    },
    {
        id: 'kick',
        label: 'Kick',
        defaultUrl: 'rtmps://fa723fc1b171.global-contribute.live-video.net:443/app',
        urlHint: 'Kick Server URL (RTMPS preferred on desktop)',
        keyHint: 'Kick Stream Key',
    },
];
const PRESETS_KEY = 'sacred.desktop.live.presets.v1';
const SELECTED_KEY = 'sacred.desktop.live.selectedPlatforms';
const QUALITY_KEY = 'sacred.desktop.live.quality';
const BITRATE_KEY = 'sacred.desktop.live.bitrateKbps';
let ownerUserId = null;
export function setDesktopLiveOwner(userId) {
    ownerUserId = userId?.trim() || null;
}
function scoped(base) {
    if (!ownerUserId)
        return null;
    return `${base}.u.${ownerUserId}`;
}
function readJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw)
            return fallback;
        return JSON.parse(raw);
    }
    catch {
        return fallback;
    }
}
export function createBlankPreset(platform) {
    const meta = LIVE_PLATFORMS.find((p) => p.id === platform);
    return {
        id: `${platform}-${Date.now()}`,
        label: `${meta.label} main`,
        platform,
        rtmpUrl: meta.defaultUrl,
        streamKey: '',
        title: '',
    };
}
export function loadAllPresets() {
    const key = scoped(PRESETS_KEY);
    if (!key)
        return [];
    const list = readJson(key, []);
    return Array.isArray(list) ? list : [];
}
export function loadPresetsForPlatform(platform) {
    return loadAllPresets().filter((p) => p.platform === platform);
}
export function upsertPreset(preset) {
    const key = scoped(PRESETS_KEY);
    if (!key)
        return [];
    const all = loadAllPresets().filter((p) => p.id !== preset.id);
    all.push({
        ...preset,
        label: preset.label.trim() || createBlankPreset(preset.platform).label,
        rtmpUrl: preset.rtmpUrl.trim(),
        streamKey: preset.streamKey.trim(),
        title: preset.title.trim(),
    });
    localStorage.setItem(key, JSON.stringify(all));
    return all.filter((p) => p.platform === preset.platform);
}
export function loadSelectedPlatforms() {
    const key = scoped(SELECTED_KEY);
    if (!key)
        return ['youtube'];
    const list = readJson(key, ['youtube']);
    const allowed = new Set(LIVE_PLATFORMS.map((p) => p.id));
    const cleaned = list.filter((p) => allowed.has(p));
    return cleaned.length ? cleaned.slice(0, 3) : ['youtube'];
}
export function saveSelectedPlatforms(platforms) {
    const key = scoped(SELECTED_KEY);
    if (!key)
        return;
    localStorage.setItem(key, JSON.stringify(platforms.slice(0, 3)));
}
export function loadLiveQuality() {
    const key = scoped(QUALITY_KEY);
    if (!key)
        return '720';
    const q = localStorage.getItem(key);
    if (q === '1080' || q === '1440')
        return q;
    return '720';
}
export function saveLiveQuality(quality) {
    const key = scoped(QUALITY_KEY);
    if (!key)
        return;
    localStorage.setItem(key, quality);
}
export function defaultLiveBitrate(quality) {
    if (quality === '1440')
        return 14000;
    if (quality === '1080')
        return 8000;
    return 4500;
}
export function liveBitrateBounds(quality) {
    if (quality === '1440')
        return { min: 6000, max: 25000 };
    if (quality === '1080')
        return { min: 2500, max: 16000 };
    return { min: 1500, max: 8000 };
}
export function loadLiveBitrate(quality) {
    const bounds = liveBitrateBounds(quality);
    const key = scoped(`${BITRATE_KEY}.${quality}`);
    const raw = key ? Number(localStorage.getItem(key)) : NaN;
    if (!Number.isFinite(raw))
        return defaultLiveBitrate(quality);
    return Math.min(bounds.max, Math.max(bounds.min, Math.round(raw)));
}
export function saveLiveBitrate(quality, kbps) {
    const bounds = liveBitrateBounds(quality);
    const next = Math.min(bounds.max, Math.max(bounds.min, Math.round(kbps)));
    const key = scoped(`${BITRATE_KEY}.${quality}`);
    if (key)
        localStorage.setItem(key, String(next));
    return next;
}
export function liveOutputSize(quality) {
    if (quality === '1440')
        return '2560×1440';
    if (quality === '1080')
        return '1920×1080';
    return '1280×720';
}
export function presetHasIngest(p) {
    const url = p?.rtmpUrl?.trim() ?? '';
    const key = p?.streamKey?.trim() ?? '';
    if (!url)
        return false;
    if (/^srt:\/\//i.test(url)) {
        return /streamid=[^&]+/i.test(url) || !!key;
    }
    return !!key;
}
/** Same rules as mobile RootEncoder joinIngestEndpoint (RTMP/SRT). */
export function joinIngestEndpoint(baseRaw, keyRaw) {
    const key = keyRaw.trim().replace(/\s+/g, '').replace(/^\//, '');
    let base = baseRaw.trim().replace(/\s+/g, '').replace(/\/$/, '');
    if (!base)
        return null;
    base = normalizeIngestBase(base);
    if (/^srt:\/\//i.test(base)) {
        if (/streamid=[^&]+/i.test(base))
            return base;
        if (!key)
            return null;
        const sep = base.includes('?') ? '&' : '?';
        return `${base}${sep}streamid=${encodeURIComponent(key)}`;
    }
    if (/^rtmps?:\/\//i.test(base)) {
        if (!key)
            return null;
        if (base.endsWith(`/${key}`))
            return base;
        return `${base}/${key}`;
    }
    return null;
}
function normalizeIngestBase(base) {
    const youtube = /youtube\.com|youtu\.be|rtmp\.youtube/i.test(base);
    const kick = /live-video\.net|kick\.com/i.test(base);
    let out = base;
    if ((youtube || kick) && /^rtmp:\/\//i.test(out)) {
        out = `rtmps://${out.slice('rtmp://'.length)}`;
    }
    return out.replace(/\/$/, '');
}
