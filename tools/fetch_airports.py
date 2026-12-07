"""Download OurAirports' airports.csv (public domain) into third_party/ourairports/ for the release build."""
import os, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
DST = os.path.join(ROOT, "third_party", "ourairports", "airports.csv")

os.makedirs(os.path.dirname(DST), exist_ok=True)
req = urllib.request.Request(URL, headers={"User-Agent": "vatsim-traffic-worldmap build"})
with urllib.request.urlopen(req, timeout=60) as r, open(DST, "wb") as f:
    f.write(r.read())
print("saved", DST, os.path.getsize(DST), "bytes")
