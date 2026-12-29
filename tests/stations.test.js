import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discover } from '../src/services.js';

test('discovers and deduplicates stations using only the local snapshot', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const near = { type: 'node', id: 1, lat: 50, lon: 7.5, tags: { network: 'Fastned' } };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      json: async () => ({
        retrieved_at: '2026-01-01T00:00:00Z',
        countries: { NL: 1 },
        elements: [
          near,
          near,
          { type: 'node', id: 2, lat: 51, lon: 7.5, tags: { brand: 'IONITY' } },
        ],
      }),
    };
  };

  try {
    const result = await discover([{ lat: 50, lon: 7 }, { lat: 50, lon: 8 }]);
    assert.deepEqual(result.stations.map((station) => station.id), ['node/1']);
    assert.deepEqual(result.countries, ['NL']);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].endsWith('/data/stations.json'), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
