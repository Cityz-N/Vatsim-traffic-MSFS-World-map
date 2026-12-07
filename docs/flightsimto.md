# flightsim.to listing (copy into the upload form)

## Title
VATSIM Traffic for the World Map

## Short description
Live VATSIM traffic in the MSFS 2020 world map: pick a free gate before you spawn.

## Category / tags
Category: Tools (or Misc)
Tags: VATSIM, traffic, world map, radar, online, utility, gates, parking

## Description

See live VATSIM traffic right in the MSFS 2020 world map, where you choose your departure airport and
parking spot. No more spawning on top of another pilot.

A **VATSIM TRAFFIC** button appears above the map scale, styled like the SimBrief button. Click it and a
small radar opens:

- Live VATSIM traffic over satellite imagery, or a dark map (MAP / SAT button)
- Centres on your departure airport as soon as you pick it
- Aircraft on the ground are drawn at their real size for the zoom level, so you can see which stands
  are taken
- Tags with callsign and aircraft type, plus departure and arrival for airborne aircraft
- Smooth movement between VATSIM's 15-second updates
- APT box: type any ICAO, IATA or local code (LFPG, CDG, 00C) to jump there
- Drag to pan, mouse wheel or +/- to zoom, click an aircraft to highlight it

Free, no account, no extra app: it only reads VATSIM's public data feed, and only while the world map is
open.

**Installation:** unzip into your Community folder so you get
`Community\vatsim-traffic-worldmap\manifest.json`.

**Compatibility:** MSFS 2020 only. Works alongside Navigraph SimBrief Dispatch and Flow Pro. Another mod
that replaces the world map template (`html_ui/Pages/FlightPlanning/FlightPlanning.html`) would conflict.

**Credits:** traffic from the VATSIM data feed. Map imagery: Powered by Esri. Satellite: Esri, Vantor,
Earthstar Geographics, and the GIS User Community. Dark map: Esri, HERE, Garmin, © OpenStreetMap
contributors, and the GIS user community. Airports from OurAirports (public domain). Not affiliated with VATSIM, Esri, Microsoft, Asobo or Navigraph.

Source code (MIT): <your GitHub link>

## Changelog (0.3.0)
First public release.

## Screenshot ideas
1. World map at a busy hub (EGLL, EDDF, KATL) with the radar open at stand level: true-size aircraft
   at the gates.
2. The collapsed VATSIM TRAFFIC button above the SimBrief and FLY buttons.
3. Zoomed out over a busy area with airborne tags (callsign, type, route).
4. The APT box with a code typed in.
5. Dark map mode.
