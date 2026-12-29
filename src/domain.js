// Provider-specific matching lives here so additional networks can be added
// without changing the map or the route calculation.
export const providers = [
  { id: 'ionity', name: 'IONITY', color: '#8c58af', aliases: ['ionity'] },
  { id: 'fastned', name: 'Fastned', color: '#e8ae23', aliases: ['fastned'] },
];

export const toLngLat = (point) => [point.lon, point.lat];
export const fromLngLat = ([lon, lat]) => ({ lon, lat });

// Approximate ground distance in meters, used only for geographic filtering.
export function distance(a, b) {
  const radians = Math.PI / 180;
  const latitudeDifference = (b.lat - a.lat) * radians;
  const longitudeDifference = (b.lon - a.lon) * radians;
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(a.lat * radians) * Math.cos(b.lat * radians)
    * Math.sin(longitudeDifference / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function matchProvider(tags) {
  const values = ['operator', 'network', 'brand', 'name']
    .flatMap((key) => (tags[key] || '').toLowerCase().split(/[;,]/))
    .map((value) => value.trim());

  return providers.find((provider) => values.some((value) =>
    provider.aliases.some((alias) =>
      new RegExp(`(^|[^a-z])${alias}([^a-z]|$)`, 'i').test(value),
    ),
  ));
}

export function normalizeStation(element) {
  const tags = element.tags || {};
  const provider = matchProvider(tags);
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!provider || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return {
    id: `${element.type}/${element.id}`,
    lat,
    lon,
    provider: provider.id,
    name: tags.name || `${provider.name} charging station`,
    tags,
    countries: element.countries || [],
  };
}

export const underLimit = (meters) => meters >= 0 && meters < 5000;

export function cumulative(points) {
  let total = 0;
  return points.map((point, index) => {
    if (index) total += distance(points[index - 1], point);
    return total;
  });
}

export function nearest(point, points) {
  let closest = { index: 0, meters: Infinity };
  points.forEach((candidate, index) => {
    const meters = distance(point, candidate);
    if (meters < closest.meters) closest = { index, meters };
  });
  return closest;
}

export function sample(points, spacing = 2000) {
  const distances = cumulative(points);
  let lastDistance = -Infinity;
  return points.filter((point, index) => {
    if (index === 0 || index === points.length - 1 || distances[index] - lastDistance >= spacing) {
      lastDistance = distances[index];
      return true;
    }
    return false;
  });
}

// The radius is a discovery filter, not the actual driving-detour calculation.
// Dense route geometry is used so a station near a bend is not missed just
// because it lies between sampled points.
export function stationsNearRoute(stations, points, radius = 8000) {
  return stations.filter((station) => {
    // Project each short geometry segment into local meters around the station.
    // Testing segments (not just vertices) also handles sparsely mapped roads.
    const latitudeScale = 111320;
    const longitudeScale = latitudeScale * Math.cos(station.lat * Math.PI / 180);
    for (let index = 1; index < points.length; index++) {
      const start = points[index - 1];
      const end = points[index];
      const ax = (start.lon - station.lon) * longitudeScale;
      const ay = (start.lat - station.lat) * latitudeScale;
      const bx = (end.lon - station.lon) * longitudeScale;
      const by = (end.lat - station.lat) * latitudeScale;
      const dx = bx - ax;
      const dy = by - ay;
      const lengthSquared = dx * dx + dy * dy;
      const fraction = lengthSquared === 0 ? 0
        : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared));
      if (Math.hypot(ax + fraction * dx, ay + fraction * dy) <= radius) return true;
    }
    return false;
  });
}

export function anchorIndices(points, waypointIndices, spacing = 30000) {
  const distances = cumulative(points);
  const anchors = new Set([0, points.length - 1, ...waypointIndices]);
  let last = 0;
  for (let index = 1; index < points.length - 1; index++) {
    if (distances[index] - distances[last] >= spacing) {
      anchors.add(index);
      last = index;
    }
  }
  return [...anchors].sort((a, b) => a - b);
}

export function sameCorridor(a, b, site, tolerance = 2000, exclusion = 15000) {
  const check = (left, right) => {
    const reference = sample(right, 500);
    return sample(left, 3000).every((point) =>
      distance(point, site) < exclusion || nearest(point, reference).meters < tolerance,
    );
  };
  return check(a, b) && check(b, a);
}

export function insertAtRouteIndex(indices, index, station) {
  const insertion = indices.findIndex((anchor) => anchor > index);
  if (insertion <= 0) return null;
  return [...indices.slice(0, insertion), station, ...indices.slice(insertion)];
}
