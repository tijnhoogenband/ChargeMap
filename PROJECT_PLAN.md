# ChargeMap — project setup and implementation plan

Status: original planning document, 27 December 2026. An experimental static implementation now exists; see [README.md](README.md) for setup, deviations, and outstanding live validation. The implementation uses dependency-free JavaScript instead of React, TypeScript, and Vite, and its route comparisons are not yet validated against real motorway fixtures.

Current implementation note: station discovery now filters the checked-in OpenStreetMap snapshot for the Netherlands, Germany, Belgium, Luxembourg and Austria; the browser no longer queries Overpass for each trip. The snapshot is a manually refreshed, potentially incomplete list, and driving-detour verification still uses online routing requests. The earlier discovery and privacy choices below describe the original plan; see the README for current behavior.

## Goal and scope

Build a public, mobile-friendly web app for planning Ioniq 6 journeys, particularly from the Netherlands to Alpine winter-sports destinations. Its main visual is an interactive map showing one selected driving route and IONITY and Fastned charging sites reachable with **less than 5 km additional driving**. Show the driving distance from the chosen current location to each site, ordered along the trip. The user can set a destination and influence the route using one or more via locations, such as a suitable location on the A3 or A61 corridor to Fiss.

The first release is a trip-planning aid, not turn-by-turn navigation or an automatic charging plan. The car's state of charge, consumption, charging time, cost, weather, live availability and winter equipment are outside the initial scope. Do not assume that a charger exists, is operational, is compatible or is reachable on the remaining battery; show unknown data as unknown.

## Important product decision: Google Maps and free routing

The requirements for the exact route Google Maps would choose at query time and a publicly accessible app requiring no paid API or subscription cannot both be guaranteed by the recommended setup. Google Routes is a separate, billed service requiring a billing-enabled project for production, although it has no-charge usage limits. OpenStreetMap-based routing can produce different routes and generally does not reproduce Google's live traffic, road closures or decisions. It must not be described as Google Maps routing or as a live-traffic route.

**Recommended default for implementation:** use openrouteservice (ORS) and OpenStreetMap for a no-subscription personal-use app, with clearly labeled data limitations. Offer a link to open the trip in Google Maps for an independent comparison; this does not import Google's route or guarantee the same route. If exact Google routing is essential, revisit the no-billing requirement and assess Google's billing and applicable terms before building that integration. Google route data must not be scraped from its website.

Free services impose quotas, availability and usage policies. Zero subscription cost is a goal, not a guarantee of unlimited usage or permanent availability. ORS requires the owner to register for a free API key; site visitors need only internet access and do not need accounts.

## User experience

1. Enter a starting address or choose **Use my location**. Browser location access requires permission and HTTPS (or localhost). Allow manual entry if denied. Use a single location snapshot and a manual refresh button; do not track continuously.
2. Enter and select a destination, e.g. Fiss, Austria. Search for optional via places or choose them on the map. A numbered highway alone is ambiguous: prompt for a concrete point on the desired carriageway and show it on the map. Support an ordered list of via points; label the route according to the actual selected points, not an inferred highway number.
3. Calculate and display the selected route, origin, destination and via markers, total distance and estimated duration. The route and charger results belong to the same calculation. Editing inputs marks results stale until recalculated.
4. Display provider filters, enabled by default for both providers. Show map markers and a synchronized, distance-sorted list with site name, provider, driving distance from start, additional route distance, and known connector/power details. Distances are kilometers, with a precise comparison performed before display rounding.
5. Selecting a result highlights and centers its marker and opens its details. Make the list and controls keyboard accessible, with text labels in addition to provider colors. Use a responsive panel on desktop and a collapsible bottom sheet on mobile.
6. Show loading, partial results, no matches, unavailable services, quota exhaustion and permission errors explicitly. Never silently label incomplete results as complete. Provide a retry action and a last-updated or retrieved-at indicator where available.

## Routing and detour definition

The selected baseline is the ORS driving-car route through the origin, the ordered via points, and the destination, using the same routing profile and preferences for all comparisons. Record its geometry, distance and via-point positions. Via points are mandatory route constraints, not just suggestions. A selected point may be snapped to a road; show its location and let the user correct a wrong carriageway.

For each candidate site, determine its position along the baseline and its corresponding interval between consecutive mandatory points. Compute a **constrained trip** with the candidate inserted in that interval, preserving all original via points in order. The extra distance is `constrained trip distance − baseline trip distance`. Include a site only when the unrounded result is strictly less than 5,000 meters and the constrained trip follows the selected route corridor. Show the constrained route's cumulative distance from the origin to the site, including preceding via points, not straight-line distance or distance from the nearest motorway.

A waypoint-only reroute can switch to a different motorway or otherwise shortcut large parts of the baseline. Therefore add enough ordered, road-snapped route anchors on both sides of each candidate to preserve the chosen corridor, including mandatory via points; validate the returned route against the baseline outside the local station diversion, and reject or mark unverified routes that change corridors. Use the same anchors for a candidate's baseline and station comparison so anchor overhead does not inflate the result. Direction-specific access and a charger on the opposite carriageway must be evaluated using actual directed driving routes, not proximity alone. Map-matching, anchor selection and the tolerance for corridor validation are implementation risks that require a prototype and real route fixtures; do not claim exact preservation until verified. A failed or ambiguous calculation is **unverified**, never automatically included as under 5 km. A slightly negative difference caused by routing or anchor effects should be investigated and flagged, not silently clamped to zero.

Candidate discovery is a separate, generous spatial prefilter around the baseline polyline, not the detour test. Use segmented, overlapping corridor queries and deduplicate by OSM identity; a single large bounding box for a long trip is too expensive. Choose and test the corridor width against known road layouts; it is an optimization, not a mathematical guarantee of finding every qualifying station. Surface this limitation and provide a way to broaden the search if practical. Query only on explicit calculation, cancel outdated requests, cache sensibly, and keep concurrency within provider limits. Calculate qualifying candidates progressively, but clearly mark pending/failed ones and do not claim a complete list until all have been checked. Do not cap the number of candidates silently.

## Proposed technology

| Concern | Initial choice | Reason and constraints |
| --- | --- | --- |
| Frontend | TypeScript, Vite, React | Static, testable application suitable for GitHub Pages. |
| Map | Leaflet and OpenStreetMap tiles | Interactive map; visible attribution and compliance with tile usage policy required. Avoid prefetching/offline tile downloads. Choose an appropriate tile provider if traffic grows. |
| Routing and place search | ORS Directions and geocoding | Free registered key, driving routes with via coordinates. Use current `https://api.heigit.org/openrouteservice/…` endpoints, verify current browser CORS, geocoding endpoint and quotas during the prototype. ORS hosted alternative-route requests have distance restrictions; do not rely on automatic alternatives for long Alpine trips. |
| Charger discovery | OpenStreetMap charging-station data via a suitable public Overpass instance | Search node/way/relation charging-station features using provider/operator/network tags and explicit aliases. Community data may be incomplete, stale, duplicated or inconsistently tagged; no live status is implied. Confirm instance policy, browser access, and fair use before selection. |
| Hosting | GitHub Pages | Public HTTPS static site from a public repository; no application server. |

Use a configurable provider registry with stable IDs, display names, colors and matching rules; keep IONITY and Fastned as data entries, not hard-coded UI branches. Do not guess missing provider tags. Normalize case and known aliases, record the original tags, distinguish site/charger elements, and deduplicate cautiously so nearby distinct sites are not merged. Inspect actual OSM tagging and validate samples before defining final rules. Retain OSM source links for corrections. Add providers later by extending the registry and tests.

For geocoding, prefer the ORS service under its own applicable terms and quota. Do not use the public OSMF Nominatim endpoint for autocomplete: its policy prohibits that and imposes strict aggregate usage limits. Check provider terms and required attribution for route results, geocoding, tiles and OSM data at implementation time.

## Architecture and data flow

A static browser application makes direct HTTPS requests to the configured providers, subject to their CORS and usage terms. It keeps temporary state in memory and may cache non-sensitive responses within provider rules. There is no application database or server in the initial design. Abstract the external services so a future backend or alternative provider can replace them without changing UI or business rules.

```text
Inputs / browser location
  → place search → selected coordinates and ordered via points
  → routing adapter → baseline route and distance
  → corridor discovery adapter → normalized candidate sites
  → route comparison service → verified detours and driving distances
  → map + ordered, filterable results
```

Suggested modules: `ui`, `domain` (route, station, provider and result types), `providers` (registry and matching), `services/routing`, `services/geocoding`, `services/stations`, and `services/detour`. Keep source-specific response formats inside adapters. Use explicit `pending`, `verified`, `unverified` and `failed` states; preserve service errors for useful feedback. Store coordinates internally as named latitude/longitude values and convert explicitly at each API boundary, because providers may use different coordinate orders.

**Credentials and privacy:** any key in a static site is public, even if stored in a build-time environment variable or GitHub Actions secret. Use provider-supported restrictions and quotas where available; do not commit a private credential or promise secrecy. If ORS cannot support a safely usable browser key under its terms, reassess deployment (e.g. a permitted free backend/proxy with rate limiting), understanding that a proxy still has hosting limits and must not expose an unrestricted relay. Location, route and place queries are sent to the relevant third-party services; explain this before location use and link their privacy policies. Avoid analytics and persistent storage of precise locations by default.

## Deployment and local setup

1. Create a GitHub repository, preferably public for GitHub Free Pages. Add the application after the routing feasibility prototype succeeds.
2. Register for an ORS Standard key and inspect its current quotas, terms and key restrictions. Do not put an unrestricted secret in source control.
3. Implement and run the Vite app locally using a supported Node.js version. Document exact install, development, test and build commands in the future README, and provide an example environment file without credentials.
4. Configure Vite's `base` for the repository path (`/<repository-name>/`) and configure a GitHub Actions build and Pages deployment. A user-site root domain needs a different base. Enable Pages in repository settings, then verify the published HTTPS URL, asset paths, location permission, service calls and attribution on a real phone.
5. Test the public build against service limits and failure cases. GitHub Pages hosts static files only; any later server-side API requires separate hosting. For a small personal project, Pages is a reasonable free default, subject to [GitHub's usage limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## Validation and acceptance criteria

- A start, Fiss destination and different A3/A61 corridor points produce distinct routes and route-specific station lists. Verify the actual rendered road; do not assume the waypoint alone selected the intended highway.
- A known station before a via point and another after it are inserted into the correct route intervals; existing via points remain ordered in every comparison.
- Known same-side and opposite-side motorway stations are checked with directed routes. A geographically nearby station with a long access loop is excluded if its extra distance is 5 km or more.
- Automated tests cover provider matching, coordinate order, candidate deduplication, via insertion, corridor validation, distance accumulation and thresholds: 4,999 m included; 5,000 m and 5,001 m excluded. Test rounding separately.
- Fixtures include roads that loop, parallel highways, an alternative motorway shortcut, a station near a via point and routing failures. Compare results with manually inspected routes; the candidate search must report any known coverage limitations.
- Origin can be typed or obtained with permission; denied location access still permits manual planning. Changing route inputs or receiving an out-of-order response cannot show obsolete stations as current.
- When a service fails, returns partial data or throttles requests, the interface says what is incomplete and offers retry; it never presents missing data as a definitive zero. Test long trips and request budgets against current ORS and Overpass limits.
- Desktop and mobile show a usable map and list with keyboard-accessible controls, visible data attribution and working HTTPS deployment. Results clearly identify their source and do not claim live availability or Google-equivalent routing.

## Implementation sequence

1. **Feasibility spike:** verify ORS browser access and terms, route and geocoding limits, OSM charger coverage, Overpass corridor queries and map tile terms. Measure requests and runtime for representative Netherlands–Fiss routes. Prototype corridor-preserving comparisons and assess whether free quotas support all candidates. Record any unmet requirements before committing to the approach.
2. **Foundation:** scaffold static app, map, configuration and deployment; create typed service adapters and error handling.
3. **Route selection:** add location/search, ordered via points, baseline route and map interaction.
4. **Stations:** add provider registry, OSM discovery, normalization and map/list results.
5. **Detours:** add route-constrained verification, progressive status, filtering, distance sorting and quota-aware scheduling.
6. **Hardening:** run acceptance tests and real-route checks, refine mobile accessibility, document limitations and deploy.

## References to verify before implementation

- [Google Routes usage and billing](https://developers.google.com/maps/documentation/routes/usage-and-billing)
- [ORS hosted API restrictions](https://giscience.github.io/openrouteservice/hosted-api-restrictions) and [endpoint migration](https://ask.openrouteservice.org/t/deprecating-api-openrouteservice-org-in-favour-of-api-heigit-org/7912/)
- [Overpass API guidance](https://wiki.openstreetmap.org/wiki/Overpass_API)
- [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/), [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/) and [OSM copyright and attribution](https://www.openstreetmap.org/copyright)
