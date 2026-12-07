"""Build the VATSIM Traffic MSFS 2020 community package.

  python -I tools/build.py --release             public package -> dist/vatsim-traffic-worldmap
                                                 + release/vatsim-traffic-worldmap-<version>.zip
  python -I tools/build.py [--install]           personal build with gate data from your Little Navmap
                                                 database (gate "TAKEN" labels) -> dist/vatsim-gates

The release build needs third_party/ourairports/airports.csv (public domain, OurAirports:
https://davidmegginson.github.io/ourairports-data/airports.csv) for the airport lookup.
It contains nothing from your own scenery or databases.

The personal build reads %APPDATA%/ABarthel/little_navmap_db/little_navmap_msfs.sqlite. Its data
describes your installed scenery, add-ons included: never publish it.
"""
import csv, json, os, shutil, sqlite3, sys, zipfile
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
VERSION = "0.3.0"
AUTHOR = "Cityz_N"
RELEASE = "--release" in sys.argv
NAME = "vatsim-traffic-worldmap" if RELEASE else "vatsim-gates"
DIST = os.path.join(ROOT, "dist", NAME)
LNM = os.path.join(os.environ.get("APPDATA", ""), "ABarthel", "little_navmap_db", "little_navmap_msfs.sqlite")
OURAIRPORTS = os.path.join(ROOT, "third_party", "ourairports", "airports.csv")
COMMUNITY = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Packages", "Microsoft.FlightSimulator_8wekyb3d8bbwe",
                         "LocalCache", "Packages", "Community")


def export_gates(out_dir):
    """Personal build only: parking spots per airport, sharded by the first two ICAO letters."""
    c = sqlite3.connect("file:" + LNM + "?mode=ro", uri=True)
    airports = {}
    for aid, ident, lat, lon, alt in c.execute(
            "select airport_id, ident, laty, lonx, altitude from airport where num_parking_gate+num_parking_ga_ramp+num_parking_cargo+num_parking_mil_cargo+num_parking_mil_combat > 0"):
        airports[aid] = (ident, round(lat, 5), round(lon, 5), int(alt or 0))
    parks = defaultdict(list)
    for aid, typ, name, num, suf, rad, lat, lon in c.execute(
            "select airport_id, type, name, number, suffix, radius, laty, lonx from parking order by parking_id"):
        if aid in airports:
            parks[aid].append([name or "", num if num is not None else -1, suf or "", typ or "",
                               round(lat, 6), round(lon, 6), int(rad or 0)])
    shards = defaultdict(dict)
    for aid, (ident, lat, lon, alt) in airports.items():
        if parks[aid]:
            key = ident[:2].upper()
            prev = shards[key].get(ident)   # a few idents repeat across files: keep the one with most spots
            if prev is None or len(prev["p"]) < len(parks[aid]):
                shards[key][ident] = {"c": [lat, lon, alt], "p": parks[aid]}
    os.makedirs(out_dir, exist_ok=True)
    n = 0
    for key, d in shards.items():
        safe = "".join(ch if ch.isalnum() else "_" for ch in key)
        with open(os.path.join(out_dir, safe + ".json"), "w", encoding="utf-8") as f:
            json.dump(d, f, separators=(",", ":"))
        n += len(d)
    print(f"gates: {n} airports in {len(shards)} shards")


def write_airports(out_dir, a, x):
    """airports.json: a = {IDENT: [lat, lon]}, x = {other code (IATA, GPS, local): IDENT}"""
    for k in list(x):             # a real ident always wins over an alias
        if k in a or x[k] not in a:
            del x[k]
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "airports.json"), "w", encoding="utf-8") as f:
        json.dump({"a": a, "x": x}, f, separators=(",", ":"))
    print(f"airports: {len(a)} idents, {len(x)} aliases")


def airports_from_lnm(out_dir):
    c = sqlite3.connect("file:" + LNM + "?mode=ro", uri=True)
    a = {}
    for ident, lat, lon in c.execute("select ident, laty, lonx from airport order by num_runways desc"):
        ident = (ident or "").upper()
        if ident and ident not in a:
            a[ident] = [round(lat, 4), round(lon, 4)]
    write_airports(out_dir, a, {})


def airports_from_ourairports(out_dir):
    if not os.path.isfile(OURAIRPORTS):
        sys.exit("missing " + OURAIRPORTS + "\ndownload https://davidmegginson.github.io/ourairports-data/airports.csv there")
    rank = {"large_airport": 0, "medium_airport": 1, "small_airport": 2, "seaplane_base": 3, "heliport": 4, "balloonport": 5}
    rows = []
    with open(OURAIRPORTS, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["type"] == "closed":
                continue
            try:
                lat, lon = float(r["latitude_deg"]), float(r["longitude_deg"])
            except ValueError:
                continue
            rows.append((rank.get(r["type"], 9), r, lat, lon))
    rows.sort(key=lambda t: t[0])  # bigger airports first: they win shared codes
    a, x = {}, {}
    for _, r, lat, lon in rows:
        ident = r["ident"].strip().upper()
        if not ident or ident in a:
            continue
        a[ident] = [round(lat, 4), round(lon, 4)]
        for code in (r["icao_code"], r["gps_code"], r["iata_code"], r["local_code"]):
            code = (code or "").strip().upper()
            if code and code != ident and code not in x:
                x[code] = ident
    write_airports(out_dir, a, x)


def build():
    if os.path.isdir(DIST):
        shutil.rmtree(DIST)
    ui = os.path.join(DIST, "html_ui", "Pages")
    shutil.copytree(os.path.join(SRC, "VatsimGates"), os.path.join(ui, "VatsimGates"))
    data = os.path.join(ui, "VatsimGates", "data")
    js = os.path.join(ui, "VatsimGates", "vatgates.js")
    with open(js, encoding="utf-8") as f:
        code = f.read()
    if RELEASE:
        assert "var HAS_GATES = true;" in code
        code = code.replace("var HAS_GATES = true;", "var HAS_GATES = false;")
        airports_from_ourairports(data)
    else:
        export_gates(data)
        airports_from_lnm(data)
    with open(js, "w", encoding="utf-8", newline="\n") as f:
        f.write(code)
    # world map page template: Asobo's FlightPlanning.html + our two script tags (kept in src/)
    os.makedirs(os.path.join(ui, "FlightPlanning"), exist_ok=True)
    shutil.copy(os.path.join(SRC, "FlightPlanning", "FlightPlanning.html"), os.path.join(ui, "FlightPlanning", "FlightPlanning.html"))
    manifest = {
        "dependencies": [], "content_type": "MISC",
        "title": "VATSIM Traffic (World Map)" if RELEASE else "VATSIM Traffic (World Map) - personal",
        "manufacturer": "", "creator": AUTHOR, "package_version": VERSION,
        "minimum_game_version": "1.30.0", "release_notes": {"neutral": {"LastUpdate": "", "OlderHistory": ""}},
    }
    entries, total = [], 0
    for dp, _, fs in os.walk(DIST):
        for fn in fs:
            full = os.path.join(dp, fn)
            rel = os.path.relpath(full, DIST).replace("\\", "/")
            st = os.stat(full)
            total += st.st_size
            entries.append({"path": rel, "size": st.st_size,
                            "date": int(st.st_mtime * 10000000) + 116444736000000000})
    entries.sort(key=lambda e: e["path"])
    with open(os.path.join(DIST, "layout.json"), "w", encoding="utf-8") as f:
        json.dump({"content": entries}, f, indent=2)
    manifest["total_package_size"] = str(total).zfill(20)
    with open(os.path.join(DIST, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"built {DIST}: {len(entries)} files, {total/1e6:.1f} MB")


def make_zip():
    out = os.path.join(ROOT, "release")
    os.makedirs(out, exist_ok=True)
    zp = os.path.join(out, f"{NAME}-{VERSION}.zip")
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
        for dp, _, fs in os.walk(DIST):
            for fn in fs:
                full = os.path.join(dp, fn)
                z.write(full, os.path.join(NAME, os.path.relpath(full, DIST)))
    print(f"zip {zp}: {os.path.getsize(zp)/1e6:.1f} MB")


def stage_github():
    """release/github: exactly the files for the repository (no dist, data or personal builds)."""
    dst = os.path.join(ROOT, "release", "github")
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    os.makedirs(dst)
    for fn in ("README.md", "LICENSE", "CHANGELOG.md", ".gitignore"):
        shutil.copy(os.path.join(ROOT, fn), dst)
    ign = shutil.ignore_patterns("__pycache__", "*.pyc")
    for d in ("docs", "src", "tools"):
        shutil.copytree(os.path.join(ROOT, d), os.path.join(dst, d), ignore=ign)
    print("github files staged in", dst)


def install():
    running = os.popen('tasklist /FI "IMAGENAME eq FlightSimulator.exe"').read()
    if "FlightSimulator.exe" in running:
        sys.exit("MSFS is running: close it before installing")
    dst = os.path.join(COMMUNITY, NAME)
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    shutil.copytree(DIST, dst)
    print("installed to", dst)


if __name__ == "__main__":
    build()
    if RELEASE:
        make_zip()
        stage_github()
    if "--install" in sys.argv:
        install()
