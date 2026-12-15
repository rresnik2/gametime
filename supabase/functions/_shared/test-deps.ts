// deno-lint-ignore-file require-await
// (Test doubles implement async interfaces and often have nothing to await.)
// Test helpers for the viewer functions (not a test file itself): a fake world behind
// ViewerDeps that records what the function asked and sent.
import assert from 'node:assert/strict';
import type { SessionRow, StreamRow, Viewer, ViewerDeps } from './viewer-action.ts';

export const STREAM = '6f1c2b9e-0d4a-4c51-9a63-3b7d2e8f4a10';
export const STREAMER = '00000000-0000-4000-b000-000000000006';
export const VIEWER = '00000000-0000-4000-b000-000000000003';

export type World = {
  viewer: Viewer | null;
  stream: StreamRow | null;
  session: SessionRow | null;
  blocked: boolean;
  username: string | null;
  cooldownLeft: number;
  broadcastError?: Error;
};

export function setup(overrides: Partial<World> = {}) {
  const world: World = {
    viewer: { id: VIEWER, isAnonymous: false },
    stream: { user_id: STREAMER, status: 'live' },
    session: { raids_enabled: true, omens_enabled: true, chaos_enabled: false },
    blocked: false,
    username: 'kartqueen',
    cooldownLeft: 0,
    ...overrides,
  };
  const calls = {
    auth: [] as (string | null)[],
    blockChecks: [] as [string, string][],
    cooldowns: [] as [string, string, number][],
    sent: [] as { topic: string; event: string; payload: Record<string, unknown> }[],
    logs: [] as string[],
  };
  const deps: ViewerDeps = {
    async viewerFromAuth(authorization) {
      calls.auth.push(authorization);
      return authorization === 'Bearer good' ? world.viewer : null;
    },
    async getStream(id) {
      return id === STREAM ? world.stream : null;
    },
    async getSession(id) {
      return id === STREAM ? world.session : null;
    },
    async isBlockedBy(blocker, blocked) {
      calls.blockChecks.push([blocker, blocked]);
      return world.blocked;
    },
    async getUsername(id) {
      return id === VIEWER ? world.username : null;
    },
    async claimCooldown(viewerId, key, seconds) {
      calls.cooldowns.push([viewerId, key, seconds]);
      return world.cooldownLeft;
    },
    async broadcast(message) {
      if (world.broadcastError) throw world.broadcastError;
      calls.sent.push(message);
    },
    newRequestId: () => 'req-1',
    log(message) {
      calls.logs.push(message);
    },
  };
  return { deps, calls };
}

export function post(body: unknown, authorization: string | null = 'Bearer good'): Request {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (authorization) headers.authorization = authorization;
  return new Request('http://localhost/functions/v1/viewer-action', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

export type Handle = (request: Request, deps: ViewerDeps) => Promise<Response>;

export async function call(handle: Handle, world: Partial<World>, request: Request) {
  const { deps, calls } = setup(world);
  const response = await handle(request, deps);
  return { status: response.status, body: await response.json(), calls };
}

/** A refusal: the status and reason, and nothing sent or claimed. */
export async function assertRefused(
  handle: Handle,
  world: Partial<World>,
  request: Request,
  status: number,
  result: string,
) {
  const r = await call(handle, world, request);
  assert.equal(r.status, status);
  assert.equal(r.body.result, result);
  assert.deepEqual(r.calls.sent, [], 'nothing is sent');
  assert.deepEqual(r.calls.cooldowns, [], 'the cooldown is not used up');
  return r;
}
