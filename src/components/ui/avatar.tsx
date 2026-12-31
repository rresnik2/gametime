import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme/tokens';

import { AppText } from './app-text';

export type AvatarProps = {
  username: string;
  uri?: string | null;
  size?: number;
};

/** A round picture, or the username's initial when there's none or it doesn't load (a deleted file). */
export function Avatar({ username, uri, size = 40 }: AvatarProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (uri && uri !== failedUri) {
    return (
      <Image
        source={{ uri }}
        onError={() => setFailedUri(uri)}
        style={[styles.base, shape]}
        accessibilityRole="image"
        accessibilityLabel={`${username}'s avatar`}
      />
    );
  }
  return (
    <View
      style={[styles.base, styles.fallback, shape]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${username}'s avatar`}>
      <AppText variant="bodyStrong" style={{ fontSize: size * 0.4, lineHeight: size * 0.5 }}>
        {username.charAt(0).toUpperCase()}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { borderWidth: 2, borderColor: colors.text },
  fallback: {
    backgroundColor: colors.primaryFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
