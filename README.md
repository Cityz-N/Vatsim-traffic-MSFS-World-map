# VATSIM Traffic for the MSFS 2020 World Map

See live VATSIM traffic right in the Microsoft Flight Simulator 2020 world map, where you pick your
departure airport and parking spot, so you can choose a gate nobody on the network is sitting at.

A **VATSIM TRAFFIC** button sits above the map scale, styled like the SimBrief button. Click it to
open a small radar:

- Live VATSIM traffic over satellite imagery, or a dark map with the **MAP / SAT** button.
- The radar centres on your departure airport as soon as you select it.
- **Aircraft on the ground are drawn at their real size** for the zoom level (wingspan by type), so
  you can see which stands are taken. Airborne aircraft use a fixed-size icon.
- Tags show the callsign and aircraft type, plus departure and arrival for airborne aircraft.
- Aircraft keep moving smoothly between the 15-second VATSIM updates.
- **APT**: type any ICAO, IATA or local code (`LFPG`, `CDG`, `00C`) and press Enter to centre the map there.
- Drag to pan, mouse wheel or **+ / -** to zoom, click an aircraft to highlight it.

No account, no extra app and no paid service: it only reads VATSIM's public data feed.

## Install

1. Download the latest `vatsim-traffic-worldmap-x.y.z.zip` from
   [Releases](../../releases) or flightsim.to.
2. Unzip it into your MSFS 2020 **Community** folder, so you get
   `Community\vatsim-traffic-worldmap\manifest.json`.
3. Start the sim and open the world map.

To uninstall, delete the `vatsim-traffic-worldmap` folder.

## Compatibility

- Microsoft Flight Simulator 2020 (PC). MSFS 2024 is not supported.
- The mod adds two script lines to the world map page
  (`html_ui/Pages/FlightPlanning/FlightPlanning.html`). It works alongside mods that change the page
  around it, such as Navigraph SimBrief Dispatch and Flow Pro. Another mod that replaces that same file
  would conflict.
- No game files are replaced beyond that page template, and the sim's own scripts are left untouched,
  so a sim update can't be reverted by this mod.

## Data and credits

- Traffic: [VATSIM data feed](https://data.vatsim.net/v3/vatsim-data.json), fetched every 15 seconds
  and only while the world map is open. Positions between updates are estimated from heading and speed.
- Map imagery: Powered by Esri. Satellite: Esri, Vantor, Earthstar Geographics, and the GIS User
  Community. Dark map: Esri, HERE, Garmin, © OpenStreetMap contributors, and the GIS user community.
  The tiles load directly from Esri's servers and are never stored or redistributed. Their use is
  subject to [Esri's terms](https://www.esri.com/en-us/legal/terms/full-master-agreement), and the
  credit is shown on the map as Esri's attribution rules require.
- Airports: [OurAirports](https://ourairports.com/data/) (public domain).

The mod only sends requests to VATSIM's data feed and Esri's tile servers. It collects nothing.

This project is not affiliated with VATSIM, Esri, Microsoft, Asobo Studio or Navigraph.

## Build from source

Requires Python 3.

```
python tools/fetch_airports.py          # downloads OurAirports airports.csv into third_party/
python -I tools/build.py --release      # dist/vatsim-traffic-worldmap + release/*.zip
```

`tools/test.html` with `python -I tools/serve_test.py 8811 vatsim-traffic-worldmap` runs the radar in a
normal browser against mock sim elements. See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for how the
mod hooks into the sim and how to debug it in MSFS.

## License

MIT, see [LICENSE](LICENSE). `src/FlightPlanning/FlightPlanning.html` is Asobo Studio's world map
template with two added lines. It is not covered by the MIT license.
