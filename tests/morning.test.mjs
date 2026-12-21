import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHookUrl, pickHookValue, readHookFile } from '../scripts/morning.mjs';

test('readHookFile reads the hook line and ignores other lines', () => {
  const text = [
    '# deploy hook',
    'OTHER=value',
    '',
    'VERCEL_DEPLOY_HOOK_URL = https://api.vercel.com/v1/integrations/deploy/abc123 ',
    'VERCEL_DEPLOY_HOOK_URL=https://api.vercel.com/second',
  ].join('\r\n');
  assert.equal(readHookFile(text), 'https://api.vercel.com/v1/integrations/deploy/abc123');
});

test('readHookFile strips quotes and returns empty when missing', () => {
  assert.equal(
    readHookFile('VERCEL_DEPLOY_HOOK_URL="https://api.vercel.com/v1/integrations/deploy/abc"'),
    'https://api.vercel.com/v1/integrations/deploy/abc',
  );
  assert.equal(
    readHookFile("VERCEL_DEPLOY_HOOK_URL='https://api.vercel.com/hook'"),
    'https://api.vercel.com/hook',
  );
  assert.equal(readHookFile('SOMETHING_ELSE=https://api.vercel.com/hook'), '');
  assert.equal(readHookFile(''), '');
});

test('pickHookValue uses the environment value first and the file otherwise', () => {
  const file = 'VERCEL_DEPLOY_HOOK_URL=https://api.vercel.com/from-file';
  assert.equal(
    pickHookValue('  https://api.vercel.com/from-env  ', file),
    'https://api.vercel.com/from-env',
  );
  assert.equal(pickHookValue('', file), 'https://api.vercel.com/from-file');
  assert.equal(pickHookValue(undefined, file), 'https://api.vercel.com/from-file');
  assert.equal(pickHookValue('   ', ''), '');
});

test('checkHookUrl accepts https URLs on vercel.com', () => {
  const result = checkHookUrl('https://api.vercel.com/v1/integrations/deploy/abc123');
  assert.equal(result.ok, true);
  assert.equal(result.url.hostname, 'api.vercel.com');
  assert.equal(checkHookUrl('https://builds.vercel.com/hook').ok, true);
  assert.equal(checkHookUrl('HTTPS://API.VERCEL.COM/hook').ok, true);
});

test('checkHookUrl returns missing for an empty value', () => {
  assert.deepEqual(checkHookUrl(''), { ok: false, reason: 'missing' });
  assert.deepEqual(checkHookUrl('   '), { ok: false, reason: 'missing' });
  assert.deepEqual(checkHookUrl(undefined), { ok: false, reason: 'missing' });
});

test('checkHookUrl rejects bad URLs without echoing the value', () => {
  const bad = [
    'not-a-url',
    'http://api.vercel.com/hook',
    'https://notvercel.com/hook',
    'https://vercel.com.evil.test/hook',
    'https://evil.test/?next=https://api.vercel.com/hook',
    'ftp://api.vercel.com/hook',
  ];
  for (const value of bad) {
    const result = checkHookUrl(value);
    assert.equal(result.ok, false, value);
    assert.ok(result.reason, value);
    assert.equal(result.reason.includes('vercel.com/'), false, value);
    assert.equal(result.reason.includes('evil.test'), false, value);
  }
  assert.equal(checkHookUrl('not-a-url').reason, 'the hook URL is not a valid URL');
  assert.equal(
    checkHookUrl('http://api.vercel.com/hook').reason,
    'the hook URL must be https on vercel.com',
  );
});
