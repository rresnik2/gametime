import { Platform } from 'react-native';

/**
 * Props that make Space press a radio, checkbox, switch or tab on the web. react-native-web only
 * does that for buttons (Enter works everywhere), and Space is the key people use for these.
 */
export function pressOnSpace(onPress: () => void): object | null {
  if (Platform.OS !== 'web') return null;
  return {
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key !== ' ') return;
      e.preventDefault(); // or the page scrolls
      onPress();
    },
  };
}
