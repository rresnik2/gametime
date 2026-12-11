/**
 * The page's entry: the host's game (main.ts), or the online duo partner's view when the URL is a
 * host's invite link (`?join=<stream_id>&code=…`, P2-GAME-08). Each loads only its own code.
 */
if (new URLSearchParams(location.search).has('join')) void import('./host/partner-page.ts');
else void import('./main.ts');
