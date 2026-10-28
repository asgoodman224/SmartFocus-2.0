import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** Taptic Engine feedback. Silently does nothing where unsupported. */
export const haptics = {
  /** A light tick for changing a selection, e.g. picking a rating. */
  selection() {
    if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
  },
  /** Confirms a completed action, e.g. a saved check-in. */
  success() {
    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  },
};
