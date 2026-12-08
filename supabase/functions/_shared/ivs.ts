// The few Amazon IVS calls GameTime needs, over IVS's REST API with SigV4 (no AWS SDK, so it
// runs in Edge Functions and in `node --test` alike).
// API reference: https://docs.aws.amazon.com/ivs/latest/LowLatencyAPIReference/

import { signRequest, type AwsCredentials } from './sigv4.ts';

export type IvsConfig = {
  region: string;
  credentials: AwsCredentials;
  /** Injected in tests. */
  fetch?: typeof fetch;
};

export type IvsChannel = { arn: string; ingestEndpoint: string; playbackUrl: string };
export type IvsStreamKey = { arn: string; value: string };

export class IvsError extends Error {
  readonly type: string;
  readonly status: number;
  constructor(type: string, status: number, message: string) {
    super(`IVS ${type} (${status}): ${message}`);
    this.name = 'IvsError';
    this.type = type;
    this.status = status;
  }
}

/** OBS "Server" for a channel. IVS ingests RTMPS on 443 at `/app/`. */
export function ingestUrl(ingestEndpoint: string): string {
  return `rtmps://${ingestEndpoint}:443/app/`;
}

export function createIvsClient(config: IvsConfig) {
  const doFetch = config.fetch ?? fetch;
  const endpoint = `https://ivs.${config.region}.amazonaws.com`;

  async function call<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
    const url = `${endpoint}/${operation}`;
    const body = JSON.stringify(payload);
    const headers = await signRequest({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/json' },
      body,
      region: config.region,
      service: 'ivs',
      credentials: config.credentials,
    });
    // `host` is set by fetch itself; sending it explicitly is refused by some runtimes.
    delete headers.host;
    const response = await doFetch(url, { method: 'POST', headers, body });
    const text = await response.text();
    if (!response.ok) {
      // e.g. "ResourceNotFoundException:http://internal.amazon.com/coral/..."
      const type = (response.headers.get('x-amzn-errortype') ?? 'UnknownError').split(':')[0];
      let message = text;
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? text;
      } catch {
        // not JSON; keep the raw text
      }
      throw new IvsError(type, response.status, message);
    }
    return (text ? JSON.parse(text) : {}) as T;
  }

  return {
    /** A Basic, low-latency channel with its one stream key. */
    async createChannel(name: string, tags: Record<string, string>) {
      const out = await call<{ channel: IvsChannel; streamKey: IvsStreamKey }>('CreateChannel', {
        name,
        type: 'BASIC',
        latencyMode: 'LOW',
        authorized: false,
        tags,
      });
      return { channel: out.channel, streamKey: out.streamKey };
    },

    async deleteChannel(arn: string) {
      await call('DeleteChannel', { arn });
    },

    async listStreamKeys(channelArn: string) {
      const out = await call<{ streamKeys: { arn: string }[] }>('ListStreamKeys', { channelArn });
      return out.streamKeys;
    },

    async deleteStreamKey(arn: string) {
      await call('DeleteStreamKey', { arn });
    },

    async createStreamKey(channelArn: string) {
      const out = await call<{ streamKey: IvsStreamKey }>('CreateStreamKey', { channelArn });
      return out.streamKey;
    },

    /** Cuts off whoever is broadcasting. Not broadcasting is not an error here. */
    async stopStream(channelArn: string) {
      try {
        await call('StopStream', { channelArn });
      } catch (error) {
        if (error instanceof IvsError && error.type === 'ChannelNotBroadcasting') return;
        throw error;
      }
    },
  };
}

export type IvsClient = ReturnType<typeof createIvsClient>;
