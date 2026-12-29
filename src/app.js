import { publicOrsKey } from './config.js';
import {
  anchorIndices,
  insertAtRouteIndex,
  nearest,
  providers,
  sameCorridor,
  underLimit,
} from './domain.js';
import { discover, route, searchPlaces, wait } from './services.js';

const $ = (selector) => document.querySelector(selector);
const placesElement = $('#places');
const statusElement = $('#status');
const listElement = $('#station-list');

// All layers belonging to the current calculation are cleared together.
const map = L.map('map', { zoomControl: false }).setView([50.4, 8.1], 6);
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    + ' | Routes: <a href="https://openrouteservice.org/">openrouteservice by HeiGIT</a>',
}).addTo(map);
const layers = L.layerGroup().addTo(map);
const markers = new Map();

function newPlace(kind) {
  return { id: crypto.randomUUID(), kind, text: '', selected: null };
}

let places = [newPlace('start'), newPlace('end')];
let results = [];
const selectedProviders = new Set(providers.map((provider) => provider.id));
let controller = null;
let version = 0;
let baseline = null;
let currentSelected = null;
let mapPick = null;
let key = sessionStorage.getItem('chargemap-key') || publicOrsKey || '';
$('#api-key').value = key;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const formatKm = (meters) => `${(meters / 1000).toFixed(1)} km`;
const showStatus = (message) => { statusElement.textContent = message; };

// Invalidate outstanding calculations as soon as the user changes an input.
function invalidate() {
  version++;
  controller?.abort();
  controller = null;
  $('#calculate').disabled = false;
  if (baseline) {
    $('#summary').textContent = 'Route inputs changed. Calculate again to refresh the map and stops.';
    layers.clearLayers();
    markers.clear();
    baseline = null;
    results = [];
    renderResults();
  }
}

function drawPlaces() {
  placesElement.innerHTML = places.map((place, index) => {
    const label = place.kind === 'start' ? 'STARTING POINT'
      : place.kind === 'end' ? 'DESTINATION' : `VIA POINT ${index}`;
    const placeholder = place.kind === 'start' ? 'Where are you starting?'
      : place.kind === 'end' ? 'Where are you headed?' : 'A town or motorway location';
    return `
      <div class="place" data-id="${place.id}">
        <label for="place-${place.id}">${label}</label>
        <div class="place-row">
          <input id="place-${place.id}" value="${escapeHtml(place.text)}" placeholder="${placeholder}">
          <button type="button" class="small-button search">Search</button>
        </div>
        <div class="choices"></div>
        <div class="place-tools">
          ${place.kind === 'start' ? '<button type="button" class="locate">Use my location</button>' : ''}
          <button type="button" class="pick">Choose on map</button>
          ${place.kind === 'via' ? '<button type="button" class="remove">Remove</button>' : ''}
          <span class="chosen">${place.selected ? 'Location selected' : ''}</span>
        </div>
      </div>`;
  }).join('');
}

function renderFilters() {
  $('#filters').innerHTML = providers.map((provider) => `
    <button class="filter" data-provider="${provider.id}" aria-pressed="${selectedProviders.has(provider.id)}">
      <span class="filter-dot" style="background:${provider.color}"></span>${provider.name}
    </button>`).join('');
}

function renderResults() {
  const filtered = results.filter((station) => selectedProviders.has(station.provider));
  const shown = filtered
    .filter((station) => station.state === 'verified' && underLimit(station.detour))
    .sort((a, b) => a.driving - b.driving);
  const unresolved = filtered.filter((station) => ['failed', 'unverified'].includes(station.state));

  $('#count').textContent = String(shown.length).padStart(2, '0');
  listElement.innerHTML = shown.map((station) => {
    const provider = providers.find((item) => item.id === station.provider);
    const output = station.tags['socket:ccs:output'];
    return `
      <button class="station ${station.id === currentSelected ? 'active' : ''}"
              data-station="${escapeHtml(station.id)}">
        <span class="station-head">
          <span>${escapeHtml(station.name)}</span><span class="distance">${formatKm(station.driving)}</span>
        </span>
        <small>${escapeHtml(provider.name)} · +${formatKm(station.detour)} detour${output ? ` · ${escapeHtml(output)}` : ''}</small>
        <small>From starting point · availability unknown</small>
      </button>`;
  }).join('');

  if (unresolved.length) {
    listElement.innerHTML += `
      <p class="summary">${unresolved.length} candidate(s) could not be verified and are not included. Expand for details.</p>
      <details><summary class="source">Unverified candidates</summary>
        ${unresolved.map((station) => `
          <p class="summary">${escapeHtml(station.name)} — ${escapeHtml(station.reason || 'verification failed')} ·
            <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/${escapeHtml(station.id)}">OSM ↗</a>
          </p>`).join('')}
      </details>`;
  }

  for (const [id, marker] of markers) {
    const station = results.find((item) => item.id === id);
    if (station && selectedProviders.has(station.provider)) {
      if (!layers.hasLayer(marker)) layers.addLayer(marker);
    } else {
      layers.removeLayer(marker);
    }
  }
}

function displayStation(station) {
  const provider = providers.find((item) => item.id === station.provider);
  const marker = L.marker([station.lat, station.lon], {
    icon: L.divIcon({
      className: '',
      html: `<div class="pin ${provider.id}"></div>`,
      iconSize: [17, 17],
      iconAnchor: [8, 8],
    }),
  }).bindPopup(`
    <strong>${escapeHtml(station.name)}</strong><br>
    ${escapeHtml(provider.name)} · ${formatKm(station.driving)} from start<br>
    +${formatKm(station.detour)} detour<br>Availability unknown<br>
    <a target="_blank" rel="noreferrer" href="https://www.openstreetmap.org/${escapeHtml(station.id)}">View on OpenStreetMap ↗</a>`);

  marker.on('click', () => {
    currentSelected = station.id;
    renderResults();
  });
  markers.set(station.id, marker);
  if (selectedProviders.has(station.provider)) layers.addLayer(marker);
}

function setPlace(place, selected) {
  place.selected = selected;
  place.text = selected.label;
  invalidate();
  drawPlaces();
}

$('#save-key').onclick = () => {
  key = $('#api-key').value.trim();
  sessionStorage.setItem('chargemap-key', key);
  invalidate();
  showStatus(key ? 'API key saved for this browser tab.' : 'Enter an openrouteservice API key.');
};

placesElement.addEventListener('input', (event) => {
  const element = event.target.closest('.place');
  const place = places.find((item) => item.id === element?.dataset.id);
  if (!place) return;
  place.text = event.target.value;
  place.selected = null;
  element.querySelector('.chosen').textContent = '';
  invalidate();
});

async function findPlace(place, element, button) {
  if (!key) return showStatus('Enter and save an openrouteservice API key first.');
  if (!place.text.trim()) return showStatus('Enter a place to search.');

  const text = place.text;
  button.disabled = true;
  try {
    const options = await searchPlaces(text, key);
    if (place.text !== text) return;
    const choices = element.querySelector('.choices');
    choices.innerHTML = `<select aria-label="Choose a search result">
      <option value="">Choose a location…</option>
      ${options.map((option, index) => `<option value="${index}">${escapeHtml(option.label)}</option>`).join('')}
    </select>`;
    choices.querySelector('select').onchange = (event) => {
      if (event.target.value !== '') setPlace(place, options[Number(event.target.value)]);
    };
    if (!options.length) showStatus('No locations found; try a more specific search.');
  } catch (error) {
    showStatus(error.message);
  } finally {
    button.disabled = false;
  }
}

function useCurrentLocation(place) {
  if (!navigator.geolocation) return showStatus('Location is unavailable; enter a starting point instead.');
  showStatus('Requesting your location…');
  navigator.geolocation.getCurrentPosition(
    (position) => {
      setPlace(place, {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        label: 'My current location',
      });
      showStatus('Location selected.');
    },
    (error) => showStatus(`Location unavailable: ${error.message}. Enter a starting point instead.`),
    { enableHighAccuracy: true, timeout: 15000 },
  );
}

placesElement.addEventListener('click', (event) => {
  const element = event.target.closest('.place');
  const place = places.find((item) => item.id === element?.dataset.id);
  if (!place) return;

  if (event.target.matches('.remove')) {
    places = places.filter((item) => item !== place);
    invalidate();
    drawPlaces();
  } else if (event.target.matches('.pick')) {
    mapPick = place.id;
    $('#map-hint').textContent = 'Click the map to choose this location';
    showStatus('Click the map to choose a location. Zoom in to select the correct side of the road.');
  } else if (event.target.matches('.locate')) {
    useCurrentLocation(place);
  } else if (event.target.matches('.search')) {
    findPlace(place, element, event.target);
  }
});

map.on('click', (event) => {
  if (!mapPick) return;
  const place = places.find((item) => item.id === mapPick);
  mapPick = null;
  if (place) {
    const { lat, lng } = event.latlng;
    setPlace(place, { lat, lon: lng, label: `Map point: ${lat.toFixed(5)}, ${lng.toFixed(5)}` });
  }
  $('#map-hint').textContent = 'Location selected';
});

$('#add-via').onclick = () => {
  places.splice(places.length - 1, 0, newPlace('via'));
  invalidate();
  drawPlaces();
};

$('#filters').onclick = (event) => {
  const id = event.target.closest('[data-provider]')?.dataset.provider;
  if (!id) return;
  if (selectedProviders.has(id)) selectedProviders.delete(id);
  else selectedProviders.add(id);
  renderFilters();
  renderResults();
};

listElement.onclick = (event) => {
  const id = event.target.closest('[data-station]')?.dataset.station;
  if (!id) return;
  currentSelected = id;
  const marker = markers.get(id);
  if (marker) {
    map.setView(marker.getLatLng(), Math.max(map.getZoom(), 12));
    marker.openPopup();
  }
  renderResults();
};

// Anchors and their baseline are identical for every candidate on this trip.
// Calculate the anchored baseline once rather than once per charger.
async function prepareComparison(base, signal) {
  if (base.waypoints.length !== places.length
      || base.waypoints.some((index) => !Number.isInteger(index) || index < 0 || index >= base.points.length)) {
    throw new Error('The route did not identify every required via point.');
  }
  const indices = anchorIndices(base.points, base.waypoints);
  if (indices.length > 48) throw new Error('Route requires more anchors than the routing service permits.');
  await wait(1700, signal);
  const anchored = await route(indices.map((index) => base.points[index]), key, signal);
  return { indices, anchored };
}

async function verify(station, base, comparison, signal) {
  const closest = nearest(station, base.points);
  const insertion = insertAtRouteIndex(comparison.indices, closest.index, station);
  if (!insertion) {
    return { ...station, state: 'unverified', reason: 'Station is too close to a route endpoint.' };
  }

  const comparisonPoints = insertion.map((item) => typeof item === 'number' ? base.points[item] : item);
  const stationIndex = insertion.indexOf(station);
  await wait(1700, signal);
  const detour = await route(comparisonPoints, key, signal);

  if (!sameCorridor(base.points, comparison.anchored.points, station)
      || !sameCorridor(comparison.anchored.points, detour.points, station)) {
    return { ...station, state: 'unverified', reason: 'The calculated route may leave the selected corridor.' };
  }
  const extraDistance = detour.distance - comparison.anchored.distance;
  if (extraDistance < 0) {
    return { ...station, state: 'unverified', reason: 'The station route was unexpectedly shorter than its baseline.' };
  }
  if (detour.segments.length !== comparisonPoints.length - 1) {
    return { ...station, state: 'unverified', reason: 'The route did not contain distances for every waypoint.' };
  }
  const drivingDistance = detour.segments
    .slice(0, stationIndex)
    .reduce((total, segment) => total + segment.distance, 0);
  return { ...station, state: 'verified', detour: extraDistance, driving: drivingDistance };
}

function googleUrl(trip) {
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  url.searchParams.set('origin', `${trip[0].lat},${trip[0].lon}`);
  url.searchParams.set('destination', `${trip.at(-1).lat},${trip.at(-1).lon}`);
  if (trip.length > 2) {
    url.searchParams.set('waypoints', trip.slice(1, -1).map((point) => `${point.lat},${point.lon}`).join('|'));
  }
  url.searchParams.set('travelmode', 'driving');
  return escapeHtml(url.toString());
}

function showRoute(trip, calculatedRoute) {
  const line = L.polyline(calculatedRoute.points.map((point) => [point.lat, point.lon]), {
    color: '#236d4e', weight: 5, opacity: 0.85,
  }).addTo(layers);
  map.fitBounds(line.getBounds(), { padding: [35, 35] });
  trip.forEach((point, index) => {
    const fillColor = index === 0 ? '#266a4c' : index === trip.length - 1 ? '#19374c' : '#d99d38';
    L.circleMarker([point.lat, point.lon], {
      radius: 6, color: '#fff', weight: 3, fillColor, fillOpacity: 1,
    }).bindPopup(escapeHtml(point.label)).addTo(layers);
  });
  const totalMinutes = Math.round(calculatedRoute.duration / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  $('#summary').innerHTML = `<b>${formatKm(calculatedRoute.distance)}</b> · about ${hours}h ${minutes}m · openrouteservice<br>
    <a class="source" target="_blank" rel="noreferrer" href="${googleUrl(trip)}">Compare in Google Maps ↗</a>`;
}

async function calculate() {
  if (!key) return showStatus('Enter and save an openrouteservice API key first.');
  if (places.some((place) => !place.selected)) {
    return showStatus('Search for and select every location, or choose it on the map.');
  }

  invalidate();
  controller = new AbortController();
  const { signal } = controller;
  const run = version;
  $('#calculate').disabled = true;
  results = [];
  layers.clearLayers();
  markers.clear();
  showStatus('Calculating your route…');
  $('#summary').textContent = 'Finding your way…';

  try {
    const trip = places.map((place) => place.selected);
    const calculatedRoute = await route(trip, key, signal);
    if (signal.aborted || run !== version) return;
    baseline = calculatedRoute;
    showRoute(trip, calculatedRoute);
    $('#map-hint').textContent = 'Route shown · charger checks in progress';

    // Load the bundled snapshot and filter locally; no live charger search.
    showStatus('Finding nearby stations in the local snapshot…');
    const found = await discover(calculatedRoute.points, signal);
    if (signal.aborted || run !== version) return;
    results = found.stations.map((station) => ({ ...station, state: 'pending' }));
    renderResults();

    let completed = 0;
    let comparison;
    if (results.length) {
      showStatus(`Preparing route comparisons for ${results.length} candidates…`);
      try {
        comparison = await prepareComparison(calculatedRoute, signal);
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        results = results.map((station) => ({ ...station, state: 'unverified', reason: error.message }));
      }
    }

    if (comparison) {
      for (let index = 0; index < results.length; index++) {
        if (signal.aborted || run !== version) return;
        showStatus(`Checking driving detours ${completed}/${results.length}…`);
        try {
          results[index] = await verify(results[index], calculatedRoute, comparison, signal);
        } catch (error) {
          if (error.name === 'AbortError') throw error;
          results[index] = { ...results[index], state: 'failed', reason: error.message };
          if (error.message.includes('HTTP 429')) {
            for (let rest = index + 1; rest < results.length; rest++) {
              results[rest] = {
                ...results[rest], state: 'unverified',
                reason: 'Not checked because the routing service rate limit was reached.',
              };
            }
            completed++;
            break;
          }
        }
        completed++;
        if (results[index].state === 'verified' && underLimit(results[index].detour)) displayStation(results[index]);
        renderResults();
      }
    }

    renderResults();
    const errors = results.filter((station) => ['failed', 'unverified'].includes(station.state)).length;
    const snapshotDate = new Date(found.retrievedAt).toLocaleDateString();
    showStatus(`${completed} of ${results.length} candidates checked${errors ? `; ${errors} unverified` : ''}. `
      + `Station snapshot: ${snapshotDate} (${found.countries.join(', ')} only). `
      + 'OSM data may be incomplete or out of date; availability is unknown.');
    $('#map-hint').textContent = errors ? 'Some results are incomplete' : 'Route and verified stops';
  } catch (error) {
    if (error.name !== 'AbortError') {
      showStatus(`Could not complete the search: ${error.message}`);
      $('#map-hint').textContent = 'Search incomplete';
    }
  } finally {
    if (run === version) {
      $('#calculate').disabled = false;
      controller = null;
    }
  }
}

$('#calculate').onclick = calculate;
drawPlaces();
renderFilters();
renderResults();
