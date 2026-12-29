"""Check configured HeiGIT services without printing the API key.

Run manually: python scripts/check_services.py
This uses two API requests and does not check browser CORS or station access.
"""

import json
from pathlib import Path
import re
import sys
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parent.parent


def main():
    config = (ROOT / 'src' / 'config.js').read_text(encoding='utf-8-sig')
    match = re.search(r"export\s+const\s+publicOrsKey\s*=\s*['\"]([^'\"]*)['\"]", config)
    if not match or not match.group(1).strip():
        raise ValueError('Set publicOrsKey in src/config.js before running this check.')
    key = match.group(1).strip()

    search_request = urllib.request.Request(
        'https://api.heigit.org/photon/v1/api?q=Fiss&limit=2',
        headers={'Authorization': key},
    )
    with urllib.request.urlopen(search_request, timeout=30) as response:
        locations = json.load(response).get('features', [])
    if not locations:
        raise ValueError('Place search returned no results.')
    print('Place search: OK (%s results)' % len(locations))

    body = json.dumps({
        'coordinates': [[6.9603, 50.9375], [7.0982, 50.7374]],
        'instructions': True,
        'preference': 'recommended',
    }).encode('utf-8')
    route_request = urllib.request.Request(
        'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson',
        data=body,
        headers={'Authorization': key, 'Content-Type': 'application/json'},
    )
    with urllib.request.urlopen(route_request, timeout=30) as response:
        route = json.load(response)['features'][0]
    properties = route['properties']
    if len(properties.get('way_points', [])) != 2 or len(properties.get('segments', [])) != 1:
        raise ValueError('Route response is missing expected waypoints or segment distances.')
    print('Routing: OK (%.1f km, waypoint and segment data present)' % (properties['summary']['distance'] / 1000))


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, urllib.error.URLError) as error:
        print('Service check failed: %s' % error, file=sys.stderr)
        sys.exit(1)
