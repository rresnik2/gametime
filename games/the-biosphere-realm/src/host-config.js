"use strict";
/* Public Supabase settings for host sign-in (P3-GAME-08): the project URL and its publishable key, the
   same public values the GameTime app ships. Empty in the repo, so host features are off. build-web.mjs
   writes the deployed copy from SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, and refuses a secret key. */
const HOST_CONFIG={url:'',key:''};
