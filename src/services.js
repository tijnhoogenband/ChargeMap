import { fromLngLat, nearest, normalizeStation, stationsNearRoute, toLngLat } from './domain.js';

const HEIGIT_URL = 'https://api.heigit.org';
const STATION_SNAPSHOT_URL = new URL('../data/stations.json', import.meta.url);

async function readJson(response, service) {
  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.text()).slice(0, 200);
    } catch {
      // Some failed responses do not include a readable body.
    }
    const limit = response.status === 429 ? ' (quota or rate limit)' : '';
    throw new Error(`${service}: HTTP ${response.status}${limit}${detail ? ` — ${detail}` : ''}`);
  }
  return response.json();
}

export async function searchPlaces(text, key, signal) {
  const url = new URL(`${HEIGIT_URL}/photon/v1/api`);
  url.searchParams.set('q', text);
  url.searchParams.set('limit', '6');

  const response = await fetch(url, { headers: { Authorization: key }, signal });
  const data = await readJson(response, 'Place search');
  return (data.features || []).map((feature) => ({
    ...fromLngLat(feature.geometry.coordinates),
    label: [
      feature.properties.name,
      feature.properties.city,
      feature.properties.state,
      feature.properties.country,
    ].filter((value, index, values) => value && values.indexOf(value) === index).join(', ') || text,
  }));
}

export async function route(points, key, signal) {
  const response = await fetch(
    `${HEIGIT_URL}/openrouteservice/v2/directions/driving-car/geojson`,
    {
      method: 'POST',
      headers: { Authorization: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        coordinates: points.map(toLngLat),
        instructions: true,
        preference: 'recommended',
      }),
      signal,
    },
  );
  const data = await readJson(response, 'Routing');
  const feature = data.features?.[0];
  if (!feature?.geometry?.coordinates?.length) throw new Error('Routing returned no route.');

  return {
    points: feature.geometry.coordinates.map(fromLngLat),
    distance: feature.properties.summary.distance,
    duration: feature.properties.summary.duration,
    segments: feature.properties.segments || [],
    waypoints: feature.properties.way_points || [],
  };
}

// Fetch the file served with the app, rather than querying Overpass per trip.
// The snapshot contains raw OSM elements so source tags remain inspectable.
export async function discover(points, signal) {
  const response = await fetch(STATION_SNAPSHOT_URL, { signal });
  const snapshot = await readJson(response, 'Station snapshot');
  if (!Array.isArray(snapshot.elements) || !snapshot.retrieved_at) {
    throw new Error('Station snapshot is missing its elements or retrieval date.');
  }

  const byId = new Map();
  for (const element of snapshot.elements) {
    const station = normalizeStation(element);
    if (station) byId.set(station.id, station);
  }
  const stations = stationsNearRoute([...byId.values()], points);
  // Check nearer stops first so results appear in useful trip order while the
  // remaining driving-distance requests are still running.
  stations.sort((a, b) => nearest(a, points).index - nearest(b, points).index);
  return {
    stations,
    retrievedAt: snapshot.retrieved_at,
    countries: Object.keys(snapshot.countries || {}),
  };
}

// ORS has a per-minute quota. Keep calls spaced and allow cancellation when
// inputs change so an obsolete trip cannot keep using the user's quota.
export function wait(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, milliseconds);
    function cancel() {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}
