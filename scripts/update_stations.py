"""Refresh the checked-in OpenStreetMap charger snapshot.

This is a manual maintenance script, not part of a visitor's route search.
Run from the project root: python scripts/update_stations.py
"""

import datetime
import json
from pathlib import Path
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ENDPOINT = "https://overpass-api.de/api/interpreter"
COUNTRIES = {
    "NL": "Netherlands",
    "DE": "Germany",
    "BE": "Belgium",
    "LU": "Luxembourg",
    "AT": "Austria",
}
OUTPUT = Path(__file__).resolve().parent.parent / "data" / "stations.json"


def query_country(code):
    # Match the same four tags used by the app's provider registry. Search by
    # country boundary, not a bounding box that includes neighboring countries.
    query = '''[out:json][timeout:180];
area["ISO3166-1"="%s"]["admin_level"="2"]->.country;
nwr["amenity"="charging_station"]
  [~"^(operator|network|brand|name)$"~"ionity|fastned",i](area.country);
out center tags;''' % code
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    request = urllib.request.Request(
        ENDPOINT,
        data=body,
        headers={"User-Agent": "ChargeMap station snapshot (personal open-source project)"},
    )
    with urllib.request.urlopen(request, timeout=220) as response:
        data = json.load(response)
    if "elements" not in data or data.get("remark"):
        raise ValueError("Incomplete Overpass response: %s" % data.get("remark", "missing elements"))
    return data


def main():
    elements = {}
    countries = {}
    source_dates = {}
    for code, name in COUNTRIES.items():
        print("Fetching %s (%s)..." % (name, code), flush=True)
        response = query_country(code)
        for item in response["elements"]:
            identity = "%s/%s" % (item["type"], item["id"])
            if identity in elements:
                if code not in elements[identity]["countries"]:
                    elements[identity]["countries"].append(code)
            else:
                item["countries"] = [code]
                elements[identity] = item
        countries[code] = len(response["elements"])
        source_dates[code] = response.get("osm3s", {}).get("timestamp_osm_base")
        print("  %d matching OSM objects" % countries[code], flush=True)
        time.sleep(2)  # Be considerate of the shared public service.

    snapshot = {
        "description": "IONITY and Fastned charging-station features in five countries",
        "source": "https://www.openstreetmap.org/copyright",
        "source_endpoint": ENDPOINT,
        "retrieved_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "source_timestamps": source_dates,
        "countries": countries,
        "elements": sorted(elements.values(), key=lambda e: (e["type"], e["id"])),
    }
    # Never overwrite the previous complete snapshot if any country fails.
    temporary = OUTPUT.with_suffix(".tmp")
    temporary.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(OUTPUT)
    print("Wrote %d distinct OSM objects to %s" % (len(elements), OUTPUT))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, urllib.error.URLError) as error:
        print("Refresh failed; existing snapshot was not changed: %s" % error, file=sys.stderr)
        sys.exit(1)
