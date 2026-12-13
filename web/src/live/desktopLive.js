import { invoke } from '@tauri-apps/api/core';
import { isDesktopApp } from '../lib/platform';
export function canUseDesktopLive() {
    return isDesktopApp();
}
export async function getDesktopLiveStatus() {
    if (!isDesktopApp()) {
        return {
            streaming: false,
            recording: false,
            ffmpegAvailable: false,
            message: 'Desktop app only',
        };
    }
    return invoke('live_status');
}
export async function startDesktopLive(opts) {
    if (!isDesktopApp()) {
        throw new Error('Go Live is only available in the Sacred Esports desktop app');
    }
    return invoke('live_start', {
        destinations: opts.destinations,
        quality: opts.quality,
        bitrateKbps: opts.bitrateKbps,
        record: opts.record ?? false,
    });
}
export async function stopDesktopLive() {
    if (!isDesktopApp())
        return;
    await invoke('live_stop');
}
