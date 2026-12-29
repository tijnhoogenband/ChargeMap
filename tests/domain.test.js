import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anchorIndices,
  fromLngLat,
  insertAtRouteIndex,
  matchProvider,
  normalizeStation,
  sameCorridor,
  stationsNearRoute,
  toLngLat,
  underLimit,
} from '../src/domain.js';

test('matches explicit provider tags and leaves unknown sites out', () => {
  assert.equal(matchProvider({ operator: 'IONITY GmbH' }).id, 'ionity');
  assert.equal(matchProvider({ network: 'Fastned' }).id, 'fastned');
  assert.equal(matchProvider({ operator: 'unknown' }), undefined);
  assert.equal(normalizeStation({
    type: 'node', id: 1, lat: 50, lon: 7, tags: { amenity: 'charging_station' },
  }), null);
});

test('keeps OSM identity and coordinates', () => {
  const station = normalizeStation({
    type: 'way', id: 42, center: { lat: 50, lon: 7 }, tags: { brand: 'IONITY' },
  });
  assert.equal(station.id, 'way/42');
  assert.deepEqual(toLngLat(station), [7, 50]);
  assert.deepEqual(fromLngLat([7, 50]), { lon: 7, lat: 50 });
});

test('uses strict unrounded detour threshold', () => {
  assert.equal(underLimit(4999), true);
  assert.equal(underLimit(5000), false);
  assert.equal(underLimit(5001), false);
  assert.equal(underLimit(-1), false);
});

test('preserves ordered via anchors when inserting a station', () => {
  const points = [
    { lat: 50, lon: 7 }, { lat: 50, lon: 7.1 },
    { lat: 50, lon: 7.2 }, { lat: 50, lon: 7.3 },
  ];
  const indices = anchorIndices(points, [1, 2], 1000000);
  const station = { lat: 50, lon: 7.15 };
  assert.deepEqual(indices, [0, 1, 2, 3]);
  assert.deepEqual(insertAtRouteIndex(indices, 1, station), [0, 1, station, 2, 3]);
  assert.equal(insertAtRouteIndex(indices, 3, station), null);
});

test('finds stations near a route segment even between distant vertices', () => {
  const route = [{ lat: 50, lon: 7 }, { lat: 50, lon: 8 }];
  const nearby = { id: 'near', lat: 50.01, lon: 7.5 };
  const distant = { id: 'far', lat: 50.2, lon: 7.5 };
  assert.deepEqual(stationsNearRoute([nearby, distant], route), [nearby]);
});

test('flags a route that changes corridor far from the stop', () => {
  const selected = [{ lat: 50, lon: 7 }, { lat: 50, lon: 8 }, { lat: 50, lon: 9 }];
  const different = [{ lat: 50, lon: 7 }, { lat: 51, lon: 8 }, { lat: 50, lon: 9 }];
  assert.equal(sameCorridor(selected, different, { lat: 50, lon: 7 }, 2000, 15000), false);
  assert.equal(sameCorridor(selected, selected, { lat: 50, lon: 7 }), true);
});
