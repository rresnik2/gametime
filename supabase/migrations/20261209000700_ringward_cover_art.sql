-- Ringward's cover art (P3-GAME-01, #63; the last item of P3-DATA-06, #58).
--
-- The image is games/ringward/public/cover.png (512 × 512 PNG, drawn in code by the game's own
-- art, no lettering: the app writes the name over the tile), served from Ringward's Vercel
-- deployment like the game itself. PNG rather than SVG so React Native's image components load it.
-- The Biosphere Realm's cover comes later.

update public.games
set cover_art_url = 'https://ringward-umber.vercel.app/cover.png'
where slug = 'ringward';
