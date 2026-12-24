import { useLocalSearchParams } from 'expo-router';

import { GamePage } from '@/features/games/game-page';

/** A game's page (P3-APP-09, hi-fi D3), from Discover's tiles. */
export default function GameScreen() {
  const { slug = '' } = useLocalSearchParams<{ slug: string }>();
  return <GamePage slug={slug} />;
}
