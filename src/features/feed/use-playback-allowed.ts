import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

/**
 * False while the Live tab is out of view: another tab is open, the app is in the background,
 * or the browser tab is hidden (P2-VID-02). The feed pauses its player and resumes on return.
 */
export function usePlaybackAllowed(): boolean {
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  const [pageVisible, setPageVisible] = useState(
    Platform.OS !== 'web' || typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onChange = () => setPageVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  return focused && appActive && pageVisible;
}
