import React from 'react';
import Svg, { Path, Circle, Line, Rect, G } from 'react-native-svg';

export type AppIconName =
  | 'add-circle'
  | 'add-circle-outline'
  | 'alarm-outline'
  | 'time-outline'
  | 'bluetooth'
  | 'camera-outline'
  | 'camera-reverse-outline'
  | 'cart'
  | 'checkmark'
  | 'checkmark-circle'
  | 'chevron-back'
  | 'chevron-down'
  | 'close'
  | 'cloud-upload-outline'
  | 'copy-outline'
  | 'download-outline'
  | 'ellipsis-vertical'
  | 'eye-off-outline'
  | 'eye-outline'
  | 'flag'
  | 'flag-outline'
  | 'happy-outline'
  | 'image-outline'
  | 'images-outline'
  | 'ear'
  | 'ear-off'
  | 'log-out'
  | 'mic'
  | 'mic-off'
  | 'notifications'
  | 'volume-high'
  | 'volume-mute'
  /** Loudspeaker / speakerphone route — distinct from volume (deafen) icons. */
  | 'speaker'
  | 'notifications-off'
  | 'person-add'
  | 'person-outline'
  | 'person-remove'
  | 'person-remove-outline'
  | 'ban'
  | 'phone-down'
  | 'phone'
  | 'phone-portrait-outline'
  | 'desktop-outline'
  | 'expand'
  | 'contract'
  | 'pin'
  | 'pin-outline'
  | 'search'
  | 'send'
  | 'sparkles-outline'
  | 'star'
  | 'star-outline'
  | 'stop-circle'
  | 'videocam-outline'
  | 'broadcast'
  | 'hand-raised'
  | 'headset'
  | 'headset-off'
  | 'musical-notes'
  | 'megaphone'
  | 'zap'
  | 'refresh'
  | 'people-outline'
  | 'mic-outline'
  | 'bar-chart-outline'
  | 'map-outline'
  | 'book-outline'
  | 'calendar-outline'
  | 'trophy-outline'
  | 'settings-outline'
  | 'trash-outline'
  | 'pencil-outline'
  | 'arrow-undo'
  | 'information-circle-outline'
  | 'crown-outline'
  | 'share-social-outline'
  | 'play'
  | 'pause'
  | 'play-back'
  | 'play-forward'
  | 'chatbubble-outline'
  | 'game-controller-outline'
  | 'shield-outline'
  | 'home-outline'
  | 'heart-outline'
  | 'globe-outline'
  | 'restaurant-outline'
  | 'barbell-outline'
  | 'mail-outline'
  | 'status-outline';

type Props = {
  name: AppIconName;
  size?: number;
  color?: string;
  style?: object;
};

type Renderer = (c: string, s: number) => React.ReactElement;

const ICONS: Record<AppIconName, Renderer> = {
  'chevron-back': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18L9 12l6-6" stroke={c} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'chevron-down': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={c} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'close': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={c} strokeWidth={2.5} strokeLinecap="round" />
    </Svg>
  ),
  'ellipsis-vertical': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Circle cx="12" cy="5" r="1.5" fill={c} />
      <Circle cx="12" cy="12" r="1.5" fill={c} />
      <Circle cx="12" cy="19" r="1.5" fill={c} />
    </Svg>
  ),
  'eye-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'eye-off-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="1" y1="1" x2="23" y2="23" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'search': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="8" stroke={c} strokeWidth={2} />
      <Path d="M21 21l-4.35-4.35" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'add-circle-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={2} />
      <Path d="M12 8v8M8 12h8" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'add-circle': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="12" fill={c} />
      <Path d="M12 7v10M7 12h10" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
    </Svg>
  ),
  'download-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'cloud-upload-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M18 15l-6-6-6 6M12 9v12" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M20.39 18.39A5 5 0 0018 9h-1.26A8 8 0 103 16.3" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'flag-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'image-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="18" height="18" rx="2" stroke={c} strokeWidth={2} />
      <Circle cx="8.5" cy="8.5" r="1.5" stroke={c} strokeWidth={2} />
      <Path d="M21 15l-5-5L5 21" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'images-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="16" height="14" rx="2" stroke={c} strokeWidth={2} />
      <Path d="M6 2h16a2 2 0 012 2v12" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M18 14l-4-4-4 6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="8" cy="11" r="1.5" fill={c} />
    </Svg>
  ),
  'person-add': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9" cy="7" r="4" stroke={c} strokeWidth={2} />
      <Path d="M19 8v6M22 11h-6" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'person-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="7" r="4" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'person-remove': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9" cy="7" r="4" stroke={c} strokeWidth={2} />
      <Path d="M22 11h-6" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'person-remove-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9" cy="7" r="4" stroke={c} strokeWidth={2} />
      <Path d="M22 11h-6" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'ban': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9.5" stroke={c} strokeWidth={2} />
      <Path d="M5.3 5.3l13.4 13.4" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'stop-circle': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={2} />
      <Rect x="9" y="9" width="6" height="6" fill={c} />
    </Svg>
  ),
  'pin': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M12 2a4.5 4.5 0 014.5 4.5c0 2.5-1.5 4.5-3 6L12 22l-1.5-9.5c-1.5-1.5-3-3.5-3-6A4.5 4.5 0 0112 2z" fill={c} />
    </Svg>
  ),
  'pin-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2a4.5 4.5 0 014.5 4.5c0 2.5-1.5 4.5-3 6L12 22l-1.5-9.5c-1.5-1.5-3-3.5-3-6A4.5 4.5 0 0112 2z" stroke={c} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  ),
  'star': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" fill={c} />
    </Svg>
  ),
  'star-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" stroke={c} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  ),
  'trash-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M3 6h18M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'pencil-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M12 20h9" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'arrow-undo': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M9 14L4 9l5-5" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M4 9h10.5a5.5 5.5 0 010 11H11" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'information-circle-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={2} />
      <Path d="M12 16v-4" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Line x1="12" y1="8" x2="12.01" y2="8" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'shield-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3l7 3v5.5c0 4.3-2.9 8.1-7 9.5-4.1-1.4-7-5.2-7-9.5V6l7-3z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9 12l2 2 4-4" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'globe-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M2 12h20"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  // Fork + knife — nutrition / protein.
  'restaurant-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M3 2v7a2 2 0 002 2h4a2 2 0 002-2V2M7 2v20" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M21 15V2a5 5 0 00-5 5v6a2 2 0 002 2h3zm0 0v7" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  // Dumbbell — strength / activity plan.
  'barbell-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'mail-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M3 7l9 6 9-6"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  'home-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  'heart-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20.8 5.6a5 5 0 00-7.1 0L12 7.3l-1.7-1.7a5 5 0 00-7.1 7.1l1.7 1.7L12 21.2l7.1-7.1 1.7-1.7a5 5 0 000-7.1z"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  'crown-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M3 7l4.5 5L12 5l4.5 7L21 7l-2 12H5L3 7z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'checkmark': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M20 6L9 17l-5-5" stroke={c} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'checkmark-circle': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={2} />
      <Path d="M8 12l3 3 5-6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'play': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M7 5.5v13a1 1 0 001.5.87l11-6.5a1 1 0 000-1.74l-11-6.5A1 1 0 007 5.5z" fill={c} />
    </Svg>
  ),
  'pause': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Rect x="6" y="5" width="4" height="14" rx="1" fill={c} />
      <Rect x="14" y="5" width="4" height="14" rx="1" fill={c} />
    </Svg>
  ),
  'play-back': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M11 6.2v11.6L3.8 12 11 6.2z" fill={c} />
      <Path d="M20.2 6.2v11.6L13 12l7.2-5.8z" fill={c} />
    </Svg>
  ),
  'play-forward': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M3.8 6.2v11.6L11 12 3.8 6.2z" fill={c} />
      <Path d="M13 6.2v11.6L20.2 12 13 6.2z" fill={c} />
    </Svg>
  ),
  'share-social-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="18" cy="5" r="3" stroke={c} strokeWidth={2} />
      <Circle cx="6" cy="12" r="3" stroke={c} strokeWidth={2} />
      <Circle cx="18" cy="19" r="3" stroke={c} strokeWidth={2} />
      <Line x1="8.6" y1="13.5" x2="15.4" y2="17.5" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Line x1="15.4" y1="6.5" x2="8.6" y2="10.5" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'copy-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="9" y="9" width="13" height="13" rx="2" stroke={c} strokeWidth={2} />
      <Path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'send': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'happy-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={c} strokeWidth={2} />
      <Path d="M8 14s1.5 2 4 2 4-2 4-2" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Circle cx="9" cy="9" r="1" fill={c} />
      <Circle cx="15" cy="9" r="1" fill={c} />
    </Svg>
  ),
  'sparkles-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z" stroke={c} strokeWidth={2} strokeLinejoin="round" />
      <Path d="M19 3l.75 2.25L22 6l-2.25.75L19 9l-.75-2.25L16 6l2.25-.75L19 3z" stroke={c} strokeWidth={1.5} strokeLinejoin="round" />
    </Svg>
  ),
  'videocam-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M23 7l-7 5 7 5V7z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="1" y="5" width="15" height="14" rx="2" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'broadcast': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      {/* On-air signal — a dot radiating two nested arcs each side, reads as
          "going live" rather than media playback (which 'play' already is). */}
      <Circle cx="12" cy="12" r="2.5" fill={c} />
      <Path d="M8.5 8.5a5 5 0 000 7" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M15.5 8.5a5 5 0 010 7" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M5.5 5.5a9 9 0 000 13" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M18.5 5.5a9 9 0 010 13" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'camera-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="13" r="4" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'camera-reverse-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M20 17a2 2 0 01-2 2H6a2 2 0 01-2-2V9a2 2 0 012-2h2.3l1.2-1.6a1 1 0 01.8-.4h3.4a1 1 0 01.8.4L15.7 7H18a2 2 0 012 2z" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M8.5 13a3.5 3.5 0 015.9-2.5" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M8.5 13a3.5 3.5 0 006.3 2.1" stroke={c} strokeWidth={1.8} strokeLinecap="round" />
      <Path d="M14.6 9.7l.6 1.3-1.4.2" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9.4 16.3l-.6-1.3 1.4-.2" stroke={c} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'phone-portrait-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="5" y="2" width="14" height="20" rx="2" stroke={c} strokeWidth={2} />
      <Line x1="12" y1="18" x2="12.01" y2="18" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'desktop-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="3" width="20" height="14" rx="2" stroke={c} strokeWidth={2} />
      <Line x1="8" y1="21" x2="16" y2="21" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Line x1="12" y1="17" x2="12" y2="21" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'expand': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  'contract': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  'cart': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4zM3 6h18M16 10a4 4 0 01-8 0" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'flag': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" fill={c} />
      <Line x1="4" y1="22" x2="4" y2="15" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'notifications': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'notifications-off': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M13.73 21a2 2 0 01-3.46 0M18.63 13A17.89 17.89 0 0118 8M6.26 6.26A5.86 5.86 0 006 8c0 7-3 9-3 9h14M18 8a6 6 0 00-9.33-4.99" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="1" y1="1" x2="23" y2="23" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'alarm-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="13" r="8" stroke={c} strokeWidth={2} />
      <Path d="M12 9v4l2.5 2.5M5 3L2.5 5.5M19 3l2.5 2.5" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'time-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth={2} />
      <Path d="M12 7v5l3 2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'mic': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="9" y="2" width="6" height="12" rx="3" stroke={c} strokeWidth={2} />
      <Path d="M5 10a7 7 0 0014 0M12 19v3M9 22h6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'mic-off': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M9 9v3a3 3 0 005.12 2.12M15 9.34V5a3 3 0 00-5.94-.6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M17 16.95A7 7 0 015 10M12 19v3M9 22h6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="1" y1="1" x2="23" y2="23" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'phone': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.13 19.13 0 015 11.6a19.79 19.79 0 01-3.07-8.67A2 2 0 013.11 1h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L7.09 8.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 15.92z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'phone-down': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.13 19.13 0 015 11.6a19.79 19.79 0 01-3.07-8.67A2 2 0 013.11 1h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L7.09 8.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 15.92z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="23" y1="1" x2="17" y2="7" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Line x1="17" y1="1" x2="23" y2="7" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'hand-raised': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M18 11V6a2 2 0 00-2-2 2 2 0 00-2 2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M14 10.5V4a2 2 0 00-2-2 2 2 0 00-2 2v.5" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M10 10.5V6a2 2 0 00-2-2 2 2 0 00-2 2v4" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M18 11a2 2 0 114 0v3a8 8 0 01-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 012.83-2.82L7 15" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'headset': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M3 18v-6a9 9 0 0118 0v6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  // Audio output routes (speaker / bluetooth / earpiece) for the in-call
  // output switcher. 'headset' above doubles as the wired-headset route.
  // Door with an arrow heading out — "leave this guild / sign out".
  'log-out': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M16 17l5-5-5-5M21 12H9" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  // Deafen / "hear others" — cone + waves. Not the same as audio-route `speaker`.
  'volume-high': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M11 5L6 9H2v6h4l5 4V5z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'volume-mute': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M11 5L6 9H2v6h4l5 4V5z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="23" y1="9" x2="17" y2="15" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Line x1="17" y1="9" x2="23" y2="15" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  // Phone loudspeaker box — audio output route when on speakerphone.
  'speaker': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      {/* Speakerphone grille — a dot matrix, distinct from the bullhorn and
          the volume-wave icons used elsewhere for sound. */}
      <Rect x="4" y="5" width="16" height="14" rx="3" stroke={c} strokeWidth={2} />
      <Circle cx="9" cy="10" r="1" fill={c} />
      <Circle cx="12" cy="10" r="1" fill={c} />
      <Circle cx="15" cy="10" r="1" fill={c} />
      <Circle cx="9" cy="14" r="1" fill={c} />
      <Circle cx="12" cy="14" r="1" fill={c} />
      <Circle cx="15" cy="14" r="1" fill={c} />
    </Svg>
  ),
  'bluetooth': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6.5 7.5L17 16.5 12 21V3l5 4.5L6.5 16.5" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'ear': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6 8.5a6 6 0 1112 0c0 2.5-1.6 3.7-2.8 4.8-1 .9-1.7 1.6-1.7 3.2a2.5 2.5 0 01-5 0" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9.5 8.5a2.5 2.5 0 015 0c0 1.2-.8 1.8-1.5 2.4" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'ear-off': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6 8.5a6 6 0 1112 0c0 2.5-1.6 3.7-2.8 4.8-1 .9-1.7 1.6-1.7 3.2a2.5 2.5 0 01-5 0" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M9.5 8.5a2.5 2.5 0 015 0c0 1.2-.8 1.8-1.5 2.4" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="1" y1="1" x2="23" y2="23" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'headset-off': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M3 18v-6a9 9 0 0118 0v6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="1" y1="1" x2="23" y2="23" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'musical-notes': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18V5l12-2v13" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="6" cy="18" r="3" stroke={c} strokeWidth={2} />
      <Circle cx="18" cy="16" r="3" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'megaphone': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      {/* Bullhorn: boxy mouthpiece flaring into a tall bell, grip loop below. */}
      <Path
        d="M2 10v4a1 1 0 001 1h2v4.5a1.5 1.5 0 003 0V15h1l10 5V4L8 9H3a1 1 0 00-1 1z"
        stroke={c}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  ),
  'zap': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'refresh': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M23 4v6h-6M1 20v-6h6" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'people-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9" cy="7" r="4" stroke={c} strokeWidth={2} />
      <Path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'mic-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="9" y="2" width="6" height="12" rx="3" stroke={c} strokeWidth={2} />
      <Path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'bar-chart-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M18 20V10M12 20V4M6 20v-6" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'map-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M1 6l7-4 8 4 7-4v16l-7 4-8-4-7 4V6z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M8 2v18M16 6v18" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'book-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M4 19.5A2.5 2.5 0 016.5 17H20" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'calendar-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="5" width="18" height="16" rx="2" stroke={c} strokeWidth={2} />
      <Path d="M3 10h18" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M8 3v4M16 3v4" stroke={c} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  ),
  'trophy-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M8 21h8M12 17v4" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M7 4H4a2 2 0 000 4c0 2 1.5 4 3 5" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M17 4h3a2 2 0 010 4c0 2-1.5 4-3 5" stroke={c} strokeWidth={2} strokeLinecap="round" />
      <Path d="M12 17c-3.87 0-7-3.13-7-7V4h14v6c0 3.87-3.13 7-7 7z" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'chatbubble-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'game-controller-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Path d="M6 10v4M4 12h4M14.5 11.5h.01M17.5 14.5h.01" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7.5 6h9a5 5 0 014.9 6L21 16.5a2.5 2.5 0 01-4.3 2L15 16H9l-1.7 2.5a2.5 2.5 0 01-4.3-2L2.6 12a5 5 0 014.9-6z" stroke={c} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  'settings-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth={2} />
      <Path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" stroke={c} strokeWidth={2} />
    </Svg>
  ),
  'status-outline': (c, s) => (
    <Svg width={s} height={s} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth={2} strokeDasharray="4 3" />
      <Circle cx="12" cy="12" r="3.5" stroke={c} strokeWidth={2} />
    </Svg>
  ),
};

export function AppIcon({ name, size = 24, color = '#fff', style }: Props) {
  const render = ICONS[name];
  if (!render) return null;
  return render(color, size);
}
