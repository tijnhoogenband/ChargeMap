# ChargeMap

A small, static trip planner for finding IONITY and Fastned charging sites near a selected driving route. It uses openrouteservice (ORS), HeiGIT Photon and OpenStreetMap; Google Maps is offered as a comparison link only. See [PROJECT_PLAN.md](PROJECT_PLAN.md) for the original requirements and design rationale.

## Run locally

1. Register for a free [openrouteservice key](https://account.heigit.org/) and check its current limits and terms.
2. In this directory, run `python -m http.server 8000` (or any static HTTP server).
3. Open `http://localhost:8000`, paste your key and choose **Use key**. Search and select a start and destination, add any via points, and choose **Find charging stops**. Location access is available on localhost and HTTPS after you grant permission.

No dependency installation or build is required. The app loads Leaflet from unpkg and sends requests to HeiGIT and OpenStreetMap's tile server. These services need internet access and may rate-limit or become unavailable. A key entered on the page is held in the current browser tab's session storage. Any browser-delivered key is visible to that browser's user. Use provider-supported restrictions and quotas, and do not enter a key you cannot expose to your own browser. To let visitors use the site with only internet access, the owner can set `publicOrsKey` in `src/config.js` to a browser-appropriate key after checking the provider terms and available restrictions. That key is public and could be reused by anyone, so use only a key and quota you are willing to expose. GitHub Pages cannot keep it secret.

## Using the planner

Search is explicit: type a place, press Search and select a result. Alternatively, select a location on the map. A via point is a concrete location, not a highway number; zoom in to choose the correct road and direction. Review the displayed route before relying on results. The route and stops are cleared when inputs change. The map and list show qualifying stops in trip order; unresolved candidates appear separately and are never presented as verified. Provider buttons filter the displayed results.

The app loads the checked-in `data/stations.json` snapshot and filters it locally to stations within 8 km of the route. No Overpass query is made while planning a trip. It makes one shared anchored baseline request, then one constrained ORS request per candidate, spaced to respect the service's rate limit. It compares the anchored baseline with the route through the charger; it checks for major corridor changes and rejects negative distance differences as unverified. It includes a verified stop only if its calculated detour is strictly under 5 km. The driving distance is the cumulative distance through the station waypoint. Candidate matching uses OSM provider tags, not live station feeds. Shared services, limits and lengthy checks can result in incomplete results; failures are reported in the interface. Check station access, operational status, connector compatibility, road conditions and battery range separately. No live traffic or charger availability is supplied. The route is not guaranteed to match Google Maps.

This is an experimental route comparison, not a proof of route identity. Sparse sampling, ambiguous road geometry, OSM tagging and the 8 km discovery corridor can miss sites or produce inaccurate results. Anchoring and corridor checks have not been validated against real motorway fixtures. Station site coordinates can also snap to the wrong side of a road. Verify results against real routes before relying on them for a journey.

## Station snapshot

The snapshot covers IONITY and Fastned charging-station objects mapped in the Netherlands, Germany, Belgium, Luxembourg and Austria. The current query returned zero matches in Luxembourg; that is a result of the OSM query, not proof that no stations exist there. It is an OpenStreetMap extract, not an official or exhaustive list: missing or inconsistent provider tags, new openings, closures, duplicate mapped objects and changes since the snapshot can affect results. It has no coverage outside these five countries. The app displays the snapshot date and its geographic scope. The JSON includes the source timestamp, raw tags and OSM IDs, so each object can be inspected and corrected in OpenStreetMap.

To refresh the snapshot manually from the project root, run:

```powershell
python scripts/update_stations.py
```

The script queries the public Overpass API once per country and replaces the file only after all five queries succeed. It can take several minutes; please use it sparingly. Check the resulting counts and timestamp before committing a refresh. Station data is © OpenStreetMap contributors and subject to the [Open Database Licence](https://www.openstreetmap.org/copyright).

## Publish to GitHub Pages

Push the repository to GitHub. Under **Settings → Pages**, choose **GitHub Actions** as the source. The included workflow publishes the static files on pushes to `main`; the resulting site is HTTPS and works under a repository subpath. By default each visitor supplies their own key; the optional public-key configuration above removes that requirement. Keep the repository public if your GitHub plan requires this for Pages. HTTPS is required for browser geolocation outside localhost.

## Tests

With Node.js 18 or newer installed, run `node --test tests`. Tests cover pure routing helpers and provider normalization; they do not call third-party services. You can also run `python scripts/check_services.py` to check the key in `src/config.js` against live place search and a short route; it uses two requests without printing your key. A browser is required for an end-to-end test, including the A3/A61 routes to Fiss, mobile layout, CORS, provider quotas and service policies. Each candidate costs one routing call, in addition to the route and shared baseline; avoid repeated searches and watch your quota. The app sends calls sequentially with a delay, but shared provider limits still apply.

## Privacy and data

The start, destination, via coordinates and candidate stations are sent to HeiGIT for routing, and map tiles reveal the viewed area to the tile provider. Address searches go to HeiGIT Photon. Station discovery uses the local snapshot; Overpass is contacted only when the owner manually refreshes it. See [HeiGIT privacy information](https://heigit.org/privacy-policy/) and the [OpenStreetMap Foundation privacy policy](https://wiki.osmfoundation.org/wiki/Privacy_Policy). No analytics, backend or long-term location storage is included. OSM data is attributed in the app and each station links to its OSM source.
