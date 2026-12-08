import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amzDate, signRequest } from './sigv4.ts';

// AWS's published SigV4 test suite: "post-vanilla" and "get-vanilla" (example credentials, not real).
const credentials = {
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};
const now = new Date('2015-08-30T12:36:00Z');

test('amzDate formats a basic ISO 8601 timestamp', () => {
  assert.equal(amzDate(now), '20150830T123600Z');
});

test('matches the AWS test suite: get-vanilla', async () => {
  const headers = await signRequest({
    method: 'GET',
    url: 'https://example.amazonaws.com/',
    body: '',
    region: 'us-east-1',
    service: 'service',
    credentials,
    now,
  });
  assert.equal(
    headers.authorization,
    'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, ' +
      'SignedHeaders=host;x-amz-date, ' +
      'Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
  );
});

test('matches the AWS test suite: post-vanilla', async () => {
  const headers = await signRequest({
    method: 'POST',
    url: 'https://example.amazonaws.com/',
    body: '',
    region: 'us-east-1',
    service: 'service',
    credentials,
    now,
  });
  assert.equal(
    headers.authorization,
    'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, ' +
      'SignedHeaders=host;x-amz-date, ' +
      'Signature=5da7c1a2acd57cee7505fc6676e4e544621c30862966e37dddb68e92efbe5d6b',
  );
});

test('signs and sends the session token when there is one', async () => {
  const headers = await signRequest({
    method: 'POST',
    url: 'https://ivs.us-west-2.amazonaws.com/CreateChannel',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    region: 'us-west-2',
    service: 'ivs',
    credentials: { ...credentials, sessionToken: 'token' },
    now,
  });
  assert.equal(headers['x-amz-security-token'], 'token');
  assert.match(headers.authorization, /SignedHeaders=content-type;host;x-amz-date;x-amz-security-token,/);
  assert.equal(headers.host, 'ivs.us-west-2.amazonaws.com');
});
