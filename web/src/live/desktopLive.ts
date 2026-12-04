import { invoke } from '@tauri-apps/api/core';
import { isDesktopApp } from '../lib/platform';

export type DesktopLiveStatus = {
  streaming: boolean;
  ffmpegAvailable: boolean;
  message?: string;
};

export function canUseDesktopLive(): boolean {
  return isDesktopApp();
}

export async function getDesktopLiveStatus(): Promise<DesktopLiveStatus> {
  if (!isDesktopApp()) {
    return { streaming: false, ffmpegAvailable: false, message: 'Desktop app only' };
  }
  return invoke<DesktopLiveStatus>('live_status');
}

export async function startDesktopLive(opts: {
  destinations: string[];
  quality: '720' | '1080';
}): Promise<void> {
  if (!isDesktopApp()) {
    throw new Error('Go Live is only available in the Sacred Esports desktop app');
  }
  await invoke('live_start', {
    destinations: opts.destinations,
    quality: opts.quality,
  });
}

export async function stopDesktopLive(): Promise<void> {
  if (!isDesktopApp()) return;
  await invoke('live_stop');
}
