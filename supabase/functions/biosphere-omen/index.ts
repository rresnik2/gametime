// Edge Function entry (Deno). The logic and its tests are in handler.ts and
// ../_shared/viewer-action.ts; this file only wires the real dependencies to them.
// No secrets of its own: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
// Needs migrations 20261208000300 (omens_enabled, chaos_enabled) and 20261209000300
// (claim_viewer_cooldown) on the project.

import { createViewerDeps } from '../_shared/viewer-deps.ts';
import { handle } from './handler.ts';

const deps = createViewerDeps();

Deno.serve((request) => handle(request, deps));
