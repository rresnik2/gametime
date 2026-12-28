import { useLocalSearchParams } from 'expo-router';

import { GameWatch } from '@/features/games/game-watch';

/** The feed filtered to a game (P3-APP-09, hi-fi D4); `?stream=<id>` starts at that stream. */
export default function GameWatchScreen() {
  const { slug = '' } = useLocalSearchParams<{ slug: string }>();
  return <GameWatch slug={slug} />;
}
