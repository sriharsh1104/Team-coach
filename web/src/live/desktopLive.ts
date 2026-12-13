import { invoke } from '@tauri-apps/api/core';
import { isDesktopApp } from '../lib/platform';

export type DesktopLiveStatus = {
  streaming: boolean;
  recording: boolean;
  ffmpegAvailable: boolean;
  message?: string;
  recordPath?: string;
};

export function canUseDesktopLive(): boolean {
  return isDesktopApp();
}

export async function getDesktopLiveStatus(): Promise<DesktopLiveStatus> {
  if (!isDesktopApp()) {
    return {
      streaming: false,
      recording: false,
      ffmpegAvailable: false,
      message: 'Desktop app only',
    };
  }
  return invoke<DesktopLiveStatus>('live_status');
}

export async function startDesktopLive(opts: {
  destinations: string[];
  quality: '720' | '1080' | '1440';
  bitrateKbps: number;
  record?: boolean;
}): Promise<DesktopLiveStatus> {
  if (!isDesktopApp()) {
    throw new Error('Go Live is only available in the Sacred Esports desktop app');
  }
  return invoke<DesktopLiveStatus>('live_start', {
    destinations: opts.destinations,
    quality: opts.quality,
    bitrateKbps: opts.bitrateKbps,
    record: opts.record ?? false,
  });
}

export async function stopDesktopLive(): Promise<void> {
  if (!isDesktopApp()) return;
  await invoke('live_stop');
}
