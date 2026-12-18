import { InteractionManager, Platform } from 'react-native';

/**
 * Android often drops / mis-presents a second RN Modal if it opens in the
 * same frame as another Modal closing (e.g. options sheet → confirm). Wait
 * for interactions + a short beat so the themed ConfirmModalHost can show
 * instead of a broken / system-looking dialog.
 */
export function runAfterModalDismiss(fn: () => void) {
  const delayMs = Platform.OS === 'android' ? 320 : 40;
  InteractionManager.runAfterInteractions(() => {
    setTimeout(fn, delayMs);
  });
}
