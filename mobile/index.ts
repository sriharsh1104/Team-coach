// Must run before any LiveKit / WebRTC import — Hermes often lacks WeakRef.
import './src/polyfills/weakRef';

import Constants from 'expo-constants';
import { registerRootComponent } from 'expo';
import * as Sentry from '@sentry/react-native';

import App from './App';

// Catches native-process crashes (e.g. a native module throwing outside any
// JS try/catch) that React's own error boundary can never see — those kill
// the app outright instead of rendering a fallback screen. No-ops if
// SENTRY_DSN isn't set (local dev builds).
const sentryDsn = Constants.expoConfig?.extra?.sentryDsn as string | undefined;
if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: (Constants.expoConfig?.extra?.appEnv as string) ?? 'development',
    tracesSampleRate: 0,
  });
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
