# Development notes

## How it hooks into the sim

- The world map (`Pages/FlightPlanning`) is a transparent Coherent GT page drawn over a map the engine
  renders natively. Its JS API has no lat/lon to screen projection and no way to add markers, so the
  mod draws its own map (`src/VatsimGates/radar.js`, a 2D canvas) instead of marking the sim's.
- `html_ui/Pages/FlightPlanning/FlightPlanning.html` is the official template plus two `<script>` tags
  (`radar.js`, `vatgates.js`). It is imported by the page wrapper `FlightPlanningPage.html`, which other
  mods (SimBrief Dispatch, Flow Pro) override while still importing this file.
- The departure airport is read from the sim's `location-button.Departure` element (`m_search.ICAO`)
  every 1.5 s.
- Elements only receive the mouse (instead of the world map) when they carry a `data-input-group`
  attribute, like the sim's own non-transparent UI elements (see `applyDataInputGroup` in common.js).
- The ICAO text field uses the sim's `OnInputFieldFocus` / `OnInputFieldUnfocus`, so key presses go
  to the field and not to sim key bindings.
- The button copies the SimBrief button's position, size and colour, measured live. Without SimBrief
  it copies the FLY button's size.
- All requests are aborted and polling stops when the page hides or FLY is pressed.

## Coherent GT notes

- Fonts: `Roboto-Regular`, `Roboto-Bold` (plain "Roboto" falls back).
- A canvas is shown at its own pixel size: set `width`/`height` attributes to the on-screen pixels.
- Never let a `requestAnimationFrame` callback throw: schedule the next frame first.
- Old tile images can lose their pixels: check `img.width > 0` before `drawImage`.
- Avoid `<button>` (the sim restyles it).

## Debugging in MSFS

Enable Developer Mode, then open the Coherent debugger at http://localhost:19999 and pick the
"Flight planning" page. `VATGATES.log` lists what the script did, `VATGATES.radar` is the radar object,
`VATGATES.poll()` refetches the feed.

## Personal build with gate labels

`python -I tools/build.py --install` (without `--release`) builds `vatsim-gates`, which also marks taken
stands in the sim's gate dropdown ("- TAKEN: CALLSIGN TYPE"). The sim only gives the UI gate names, so the
coordinates come from your Little Navmap MSFS database
(`%APPDATA%\ABarthel\little_navmap_db\little_navmap_msfs.sqlite`). Sim spots are matched by order when
the count and numbers agree, otherwise by name and number, and a pilot at 3 kt or less occupies the
nearest spot within 25-50 m.

That data describes your own installed scenery, payware included: never publish a personal build.
Don't install a personal build and the release at the same time: both replace the same page template.
