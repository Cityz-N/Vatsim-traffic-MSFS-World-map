/* VATSIM Traffic for the MSFS 2020 world map (departure / arrival selection).
 * - A "VATSIM TRAFFIC" button above the map scale opens a small radar of live VATSIM traffic,
 *   centred on the selected departure airport (radar.js).
 * - Personal builds only (HAS_GATES): marks parking spots in the sim's gate dropdown that a connected
 *   VATSIM pilot is parked on, using gate coordinates exported from the user's Little Navmap database.
 * Data: https://data.vatsim.net/v3/vatsim-data.json (free, no account), fetched every 15 s and only
 * while the world map page is shown. Airports: data/airports.json.
 * The sim's own scripts are not replaced: LocationButtonElement is wrapped at runtime, so a sim update
 * to FlightPlanningComponents.js is not reverted by this mod. */
(function () {
    "use strict";
    var HAS_GATES = true;         // build.py --release sets this to false (no gate data in public builds)
    var FEED = "https://data.vatsim.net/v3/vatsim-data.json";
    var DATA = "/Pages/VatsimGates/data/";
    var POLL_MS = 15000;          // VATSIM feed refresh rate; do not go lower
    var NEAR_M = 6000;          // pilots within this of the airport reference point are listed
    var GROUND_KT = 40;         // above this a pilot is not "on the ground at the airport"
    var PARKED_KT = 3;          // at or below this a pilot can occupy a gate

    var S = window.VATGATES = {
        version: "0.3.0", pilots: null, feedTime: null, feedError: null, shards: {}, shardWait: {},
        last: {}, airport: null, sig: {}, mapping: {}, log: [], shown: true, collapsed: false
    };
    function log(m) { S.log.push(new Date().toISOString().substr(11, 8) + " " + m); if (S.log.length > 60) S.log.shift(); try { console.log("[vatgates] " + m); } catch (e) { } }

    var pending = [];   // open requests, aborted when the page hides (flight loading tears the view down)
    function abortAll() {
        var p = pending; pending = [];
        for (var i = 0; i < p.length; i++) { try { p[i].onreadystatechange = null; p[i].abort(); } catch (e) { } }
    }
    function getJSON(url, cb) {
        if (S.hidden) { cb(new Error("hidden")); return; }
        var x = new XMLHttpRequest();
        pending.push(x);
        x.onreadystatechange = function () {
            if (x.readyState !== 4) return;
            var k = pending.indexOf(x); if (k >= 0) pending.splice(k, 1);
            if (S.hidden) return;
            if ((x.status === 200 || x.status === 0) && x.responseText) {
                var d; try { d = JSON.parse(x.responseText); } catch (e) { cb(e); return; }
                cb(null, d);
            } else cb(new Error("HTTP " + x.status));
        };
        try { x.open("GET", url, true); x.send(); } catch (e) { cb(e); }
    }

    // ---------- geometry ----------
    function distM(la1, lo1, la2, lo2) {
        var k = Math.PI / 180, x = (lo2 - lo1) * k * Math.cos((la1 + la2) * k / 2), y = (la2 - la1) * k;
        return Math.sqrt(x * x + y * y) * 6371000;
    }

    // ---------- gate data ----------
    function shardKey(icao) { return icao.substr(0, 2).toUpperCase().replace(/[^A-Z0-9]/g, "_"); }
    function airportData(icao) {
        if (!HAS_GATES) return null;
        var sh = S.shards[shardKey(icao)];
        return sh ? sh[icao.toUpperCase()] || null : undefined;   // undefined = shard not loaded yet
    }
    function loadShard(icao, done) {
        if (!HAS_GATES) { done(); return; }
        var k = shardKey(icao);
        if (S.shards[k] !== undefined) { done(); return; }
        if (S.shardWait[k]) { S.shardWait[k].push(done); return; }
        S.shardWait[k] = [done];
        getJSON(DATA + k + ".json", function (err, d) {
            if (err) { log("gate data " + k + ": " + err.message); d = {}; }
            S.shards[k] = d;
            var w = S.shardWait[k]; delete S.shardWait[k];
            for (var i = 0; i < w.length; i++) w[i]();
        });
    }

    // ---------- matching sim gate names to Little Navmap parking spots ----------
    // LNM names: P=parking, G=gate, GA..GZ = gate A..Z, NONE, D=dock, NP/SP/EP/WP/NEP... = N/S/E/W parking
    function lnmTokens(p) {
        var n = p[0], t = [];
        if (n === "P") t.push("PARKING");
        else if (n === "G") t.push("GATE");
        else if (/^G[A-Z]$/.test(n)) { t.push("GATE"); t.push(n.charAt(1)); }
        else if (n === "D") t.push("DOCK");
        else if (/^(N|S|E|W|NE|NW|SE|SW)P$/.test(n)) { t.push("PARKING"); t.push(n.substr(0, n.length - 1)); }
        return t;
    }
    function simTokens(name) {
        var up = String(name || "").toUpperCase(), raw = up.split(/[^A-Z0-9]+/), words = {}, nums = [];
        for (var i = 0; i < raw.length; i++) {
            var w = raw[i]; if (!w) continue;
            var m = /^([A-Z]*)(\d+)([A-Z]*)$/.exec(w);
            if (m) { nums.push(parseInt(m[2], 10)); if (m[1]) words[m[1]] = 1; if (m[3]) words["#" + m[3]] = 1; }
            else words[w] = 1;
        }
        return { words: words, nums: nums };
    }
    function scoreMatch(st, p) {
        if (p[1] < 0 || st.nums.indexOf(p[1]) < 0) return -99;
        var s = 0, t = lnmTokens(p);
        if (p[0] && p[0] !== "NONE" && st.words[p[0]]) return 6 + (p[2] && (st.words[p[2]] || st.words["#" + p[2]]) ? 2 : 0);   // raw code shown as-is ("NP 16")
        for (var i = 0; i < t.length; i++) {
            if (t[i].length <= 2) s += st.words[t[i]] ? 3 : -3;      // gate letter / direction
            else if (st.words[t[i]]) s += 1;
        }
        if (p[2]) s += (st.words[p[2]] || st.words["#" + p[2]]) ? 2 : -1;
        return s;
    }
    // Returns array (same length as taxis) of LNM indexes, or -1 (no match) / -2 (ambiguous: list of candidates in amb)
    function mapTaxis(icao, taxis, ap) {
        var cacheKey = icao + "|" + taxis.length + "|" + (taxis[0] && taxis[0].name) + "|" + (taxis[taxis.length - 1] && taxis[taxis.length - 1].name);
        if (S.mapping[icao] && S.mapping[icao].key === cacheKey) return S.mapping[icao];
        var res = { key: cacheKey, idx: [], amb: {}, mode: "name" }, P = ap.p, i, j;
        var sts = taxis.map(function (t) { return simTokens(t.name); });
        // 1) same count and same order -> map by index (exact) if numbers agree
        if (P.length === taxis.length) {
            var agree = 0, withNum = 0;
            for (i = 0; i < P.length; i++) if (sts[i].nums.length) { withNum++; if (sts[i].nums.indexOf(P[i][1]) >= 0) agree++; }
            if (withNum > 0 && agree >= withNum * 0.9) {
                res.mode = "index";
                for (i = 0; i < P.length; i++) res.idx.push(i);
                S.mapping[icao] = res; log(icao + ": mapped " + P.length + " spots by order"); return res;
            }
        }
        // 2) by name + number
        var amb = 0, none = 0;
        for (i = 0; i < taxis.length; i++) {
            var best = -99, list = [];
            for (j = 0; j < P.length; j++) {
                var s = scoreMatch(sts[i], P[j]);
                if (s > best) { best = s; list = [j]; } else if (s === best && s > -99) list.push(j);
            }
            if (best <= -99) { res.idx.push(-1); none++; }
            else if (list.length === 1) res.idx.push(list[0]);
            else { res.idx.push(-2); res.amb[i] = list; amb++; }
        }
        log(icao + ": mapped by name, " + (taxis.length - amb - none) + " exact, " + amb + " ambiguous, " + none + " unmatched (sim " + taxis.length + " / LNM " + P.length + ")");
        S.mapping[icao] = res; return res;
    }

    // ---------- occupancy ----------
    function groundPilots(ap) {
        var out = [];
        if (!S.pilots || !ap) return out;
        var c = ap.c;
        for (var i = 0; i < S.pilots.length; i++) {
            var p = S.pilots[i];
            if (p.groundspeed > GROUND_KT) continue;
            if (Math.abs(p.latitude - c[0]) > 0.1) continue;
            var d = distM(c[0], c[1], p.latitude, p.longitude);
            if (d > NEAR_M) continue;
            if (p.altitude > c[2] + 1500) continue;   // hovering / overflying
            out.push(p);
        }
        out.sort(function (a, b) { return a.callsign < b.callsign ? -1 : 1; });
        return out;
    }
    function threshM(p) { var r = p[6] * 0.3048; return Math.max(25, Math.min(50, r + 10)); }
    // occ[lnmIndex] = pilot ; pilotSpot[callsign] = {i, d}
    function occupancy(ap, pilots) {
        var occ = {}, spot = {};
        for (var k = 0; k < pilots.length; k++) {
            var pl = pilots[k];
            if (pl.groundspeed > PARKED_KT) continue;
            var bi = -1, bd = 1e9;
            for (var j = 0; j < ap.p.length; j++) {
                var q = ap.p[j];
                var d = distM(q[4], q[5], pl.latitude, pl.longitude);
                if (d < bd) { bd = d; bi = j; }
            }
            if (bi >= 0 && bd <= threshM(ap.p[bi])) {
                if (!occ[bi] || spot[occ[bi].callsign].d > bd) { occ[bi] = pl; }
                spot[pl.callsign] = { i: bi, d: bd };
            }
        }
        return { occ: occ, spot: spot };
    }
    function typeOf(p) { return (p.flight_plan && p.flight_plan.aircraft_short) || "?"; }
    function lnmName(q) {
        var t = lnmTokens(q).join(" ");
        return (t ? t + " " : "") + (q[1] >= 0 ? q[1] : "") + (q[2] || "");
    }

    // ---------- dropdown patch ----------
    function annotate(icao, taxis) {
        var ap = airportData(icao);
        if (!ap || !S.pilots) return { taxis: taxis, sig: "" };
        var map = mapTaxis(icao, taxis, ap), oc = occupancy(ap, groundPilots(ap)).occ, sig = [], out = [];
        for (var i = 0; i < taxis.length; i++) {
            var t = taxis[i], li = map.idx[i], who = null, maybe = false;
            if (li >= 0) who = oc[li] || null;
            else if (li === -2) { var c = map.amb[i]; for (var k = 0; k < c.length; k++) if (oc[c[k]]) { who = oc[c[k]]; maybe = true; break; } }
            if (who) {
                var t2 = Object.assign(Object.create(Object.getPrototypeOf(t)), t);
                t2.__vgOrig = t;
                t2.name = t.name + "   - " + (maybe ? "MAYBE TAKEN" : "TAKEN") + ": " + who.callsign + " " + typeOf(who);
                out.push(t2); sig.push(i + who.callsign);
            } else out.push(t);
        }
        return { taxis: out, sig: sig.join(",") };
    }

    function patch() {
        if (typeof LocationButtonElement === "undefined" || !LocationButtonElement.prototype.fillDropDown) { setTimeout(patch, 500); return; }
        var proto = LocationButtonElement.prototype;
        if (proto.__vatgates) return;
        proto.__vatgates = true;
        var orig = proto.fillDropDown;
        proto.fillDropDown = function (drop, type, data, flight, locationtype, order) {
            try {
                if (type === "runways" && data && data.icao && data.airportInfos && data.airportInfos.taxis) {
                    var self = this, args = Array.prototype.slice.call(arguments), icao = String(data.icao).toUpperCase();
                    S.last[locationtype] = { self: self, args: args.slice(), icao: icao };   // copy: args[2] is replaced below
                    if (locationtype === "Departure" || !S.last.Departure || !S.last.Departure.icao) setAirport(icao);
                    if (!S.dumped || S.dumped !== icao) {   // to check the real field names via the Coherent debugger
                        S.dumped = icao;
                        try { log(icao + " taxis[0..2] = " + JSON.stringify(data.airportInfos.taxis.slice(0, 3))); } catch (e) { }
                    }
                    if (airportData(icao) === undefined) loadShard(icao, function () { refresh(true); });
                    var a = annotate(icao, data.airportInfos.taxis);
                    S.sig[locationtype] = a.sig;
                    if (a.sig) {
                        var d2 = Object.assign({}, data);
                        d2.airportInfos = Object.assign({}, data.airportInfos);
                        d2.airportInfos.taxis = a.taxis;
                        args[2] = d2;
                        return orig.apply(this, args);
                    }
                }
            } catch (e) { log("patch error: " + e.message); }
            return orig.apply(this, arguments);
        };
        log("gate dropdown patched");
    }

    // re-fill the dropdowns when occupancy changed (not while a dropdown is open)
    // Works from what the departure dropdown currently holds, so it also catches a dropdown the sim
    // filled before this script was patched in.
    function origOf(t) { return t.__vgOrig || t; }
    function scanDom() {
        if (S.hidden) return;
        var lb = document.querySelector("location-button.Departure");
        if (!lb || !lb.m_search || !lb.m_drop1) return;
        var icao = lb.m_search.ICAO ? String(lb.m_search.ICAO).toUpperCase() : null;
        if (!icao) { if (S.airport) { S.airport = null; render(); } return; }
        setAirport(icao);
        var drop = lb.m_drop1, tree = drop.m_datas;
        if (!tree || !tree.length || (drop.classList && drop.classList.contains("open"))) return;
        var gi = -1;
        for (var i = 0; i < tree.length; i++) if (tree[i] && tree[i].children && tree[i].children.length && tree[i].children[0].type === "taxi") gi = i;
        try { followSelection(icao, drop, gi >= 0 ? tree[gi].children : null); } catch (e) { log("selection error: " + e.message); }
        if (gi < 0 || !airportData(icao) || !S.pilots) return;
        if (S.dumped !== icao) {
            S.dumped = icao;
            try { log(icao + " taxis[0..2] = " + JSON.stringify(tree[gi].children.slice(0, 3).map(origOf))); } catch (e) { }
        }
        var a = annotate(icao, tree[gi].children.map(origOf));
        var shown = tree[gi].children.map(function (c) { return c.__vgOrig ? c.name : ""; }).join("|");
        var want = a.taxis.map(function (c) { return c.__vgOrig ? c.name : ""; }).join("|");
        if (shown === want) return;
        var g2 = Object.assign(Object.create(Object.getPrototypeOf(tree[gi])), tree[gi]);
        g2.children = a.taxis;
        var t2 = tree.slice(); t2[gi] = g2;
        try { drop.setVirtualTreeData(t2, drop.m_selectedID, drop.m_selectedType); log(icao + ": dropdown updated (" + (a.sig ? a.sig.split(",").length : 0) + " taken)"); }
        catch (e) { log("setVirtualTreeData error: " + e.message); }
    }
    // A new spot picked (dropdown or world map): centre the radar on it. With gate data the radar zooms to
    // the stand, otherwise it recentres on the airport (the airport change itself is handled by setAirport).
    function followSelection(icao, drop, taxis) {
        var key = icao + "|" + drop.m_selectedType + "|" + drop.m_selectedID;
        if (S.selKey === key) return;
        if (HAS_GATES && taxis && airportData(icao) === undefined) return;   // gate data still loading: retry next scan
        var sameApt = S.selKey != null && S.selKey.split("|")[0] === icao;
        S.selKey = key;
        var pos = gatePos(icao, drop, taxis);
        log("selected " + key + (pos ? " -> " + pos.join(",") : ""));
        if (!radar) return;
        if (pos) { radar.center(pos[0], pos[1], 16.5); S.centered = true; }
        else if (sameApt) radar.centerAirport(true);
    }
    function gatePos(icao, drop, taxis) {
        var ap = HAS_GATES && taxis && airportData(icao);
        if (!ap) return null;
        var id = drop.m_selectedID, i = -1, k, t;
        for (k = 0; k < taxis.length; k++) {
            t = origOf(taxis[k]);
            if (t.id === id || t.ID === id || t.index === id || t.idx === id) { i = k; break; }
        }
        if (i < 0 && /taxi|park|gate/i.test(String(drop.m_selectedType)) && typeof id === "number" && id >= 0 && id < taxis.length) i = id;
        if (i < 0) return null;
        var li = mapTaxis(icao, taxis.map(origOf), ap).idx[i];
        return li >= 0 ? [ap.p[li][4], ap.p[li][5]] : null;
    }
    function refresh() {
        try { scanDom(); } catch (e) { log("scan error: " + e.message); }
        try { centerIfNeeded(); } catch (e) { }
        render();
    }

    // ---------- button + radar panel ----------
    // Collapsed: a button copying the SimBrief button (size, colour, x), placed just above the map scale with
    // the SimBrief/FLY spacing. Open: the radar panel grows up and to the left from the button.
    var btn, panel, status, aptBox, aptInput, radar = null;
    function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
    function buildBox() {
        if (btn || !document.body) return;
        var css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/Pages/VatsimGates/vatgates.css";
        document.head.appendChild(css);
        // data-input-group: what makes the sim give the mouse to an element instead of the world map
        btn = el("div", "vg-btn"); btn.id = "vg-btn"; btn.setAttribute("data-input-group", "VG-BTN");
        var ic = document.createElement("canvas"); ic.className = "vg-icon"; btn.appendChild(ic);
        btn.appendChild(el("span", "vg-btxt", "VATSIM TRAFFIC"));
        btn.addEventListener("click", function (e) { e.stopPropagation(); setOpen(!S.open); });
        panel = el("div", "vg-panel"); panel.id = "vg-panel"; panel.setAttribute("data-input-group", "VG-PANEL");
        var radWrap = el("div", "vg-radar");
        status = el("div", "vg-status", "");
        aptBox = el("div", "vg-apt"); aptInput = document.createElement("input");
        aptInput.type = "text"; aptInput.id = "vg-apt-input"; aptInput.maxLength = 4; aptInput.placeholder = "ICAO";
        aptBox.appendChild(aptInput);
        panel.appendChild(radWrap); panel.appendChild(status); panel.appendChild(aptBox);
        panel.addEventListener("click", function (e) { e.stopPropagation(); });
        bindApt();
        document.body.appendChild(panel); document.body.appendChild(btn);
        if (window.VGRadar) {
            try { radar = S.radar = VGRadar.create(radWrap, radarApi); } catch (e) { log("radar error: " + e.message); }
        } else log("radar.js not loaded");
        layout();
        render();
    }
    function setOpen(o) {
        S.open = o;
        panel.classList.toggle("vg-open", o); btn.classList.toggle("vg-active", o);
        if (!o) hideApt();
        layout();
        if (radar) { if (o && !S.hidden) { radar.start(); radar.invalidate(); } else radar.stop(); }
        if (o && !S.hidden && feedAge() > POLL_MS) poll();   // fresh traffic as soon as it opens
    }

    // where the SimBrief / FLY buttons and the map scale are, read live (they can move or be missing)
    function visRect(e) { if (!e) return null; var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; }
    // highest visible pixel of an element and its children (the scale's +/- buttons stick out of its box)
    function contentTop(e) {
        var r = visRect(e); if (!r) return null;
        var t = r.top, all = e.querySelectorAll("*");
        for (var i = 0; i < all.length; i++) {
            var q = all[i].getBoundingClientRect();
            if (q.width > 0 && q.height > 0 && q.top < t && getComputedStyle(all[i]).visibility !== "hidden") t = q.top;
        }
        return t;
    }
    function findSimbrief() {
        var all = document.querySelectorAll("image-button, new-push-button");
        for (var i = 0; i < all.length; i++) {
            var b = all[i];
            if (b.id === "Fly" || b.id === "Resume" || b === btn) continue;
            if (/simbrief/i.test((b.getAttribute("title") || "") + " " + (b.id || "") + " " + b.textContent) && visRect(b)) return b;
        }
        return null;
    }
    function bgColour(e) {
        for (var d = 0, n = e; n && d < 4; d++, n = n.querySelector("*")) {
            var c = getComputedStyle(n).backgroundColor;
            if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
        }
        return null;
    }
    function layout() {
        if (!btn) return;
        var vh = window.innerHeight / 100, sb = findSimbrief(), fly = document.getElementById("Fly");
        var rs = visRect(sb), rf = visRect(fly), ref = rs || rf, scTop = contentTop(document.getElementById("Scale"));
        var x, w, h, top, gap = rs && rf ? Math.max(2, rf.top - rs.bottom) : 0.6 * vh;
        if (ref) {
            x = ref.left; w = ref.width; h = ref.height;
            top = (scTop != null ? scTop : ref.top) - gap - h;
        } else { w = 34 * vh; h = 4 * vh; x = window.innerWidth - w - 4 * vh; top = window.innerHeight - 22 * vh; }
        var key = [Math.round(x), Math.round(top), Math.round(w), Math.round(h)].join(",");
        if (key !== S.layoutKey) {
            S.layoutKey = key;
            btn.style.right = "auto"; btn.style.bottom = "auto";
            btn.style.left = Math.round(x) + "px"; btn.style.top = Math.round(top) + "px";
            btn.style.width = Math.round(w) + "px"; btn.style.height = Math.round(h) + "px";
            btn.style.fontSize = Math.round(h * 0.42) + "px";
            if (!S.fontDone) btn.querySelector(".vg-btxt").style.fontSize = "";
            var ic = btn.querySelector("canvas"), is = Math.round(h * 0.55);
            if (ic.width !== is) { ic.width = is; ic.height = is; if (window.VGRadar) VGRadar.icon(ic, "#ffffff"); }
            // panel: bottom-right corner just above the button, opening up and to the left
            panel.style.right = Math.round(window.innerWidth - (x + w)) + "px";
            panel.style.bottom = Math.round(window.innerHeight - top + gap) + "px";
        }
        if (sb && !S.colourDone) { var c = bgColour(sb); if (c) { btn.style.backgroundColor = c; S.colourDone = true; } }
        if (sb && !S.fontDone) copyFont(sb);
        fitText();
    }
    // the SimBrief label's font, read from the element that actually holds its text
    function copyFont(sb) {
        var best = null, all = [sb].concat(Array.prototype.slice.call(sb.querySelectorAll("*")));
        for (var i = 0; i < all.length; i++) {
            var n = all[i], own = "";
            for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) own += c.nodeValue;
            if (own.trim() && visRect(n)) { best = n; break; }
        }
        if (!best) return;
        var cs = getComputedStyle(best), t = btn.querySelector(".vg-btxt");
        t.style.fontFamily = cs.fontFamily; t.style.fontSize = cs.fontSize; t.style.fontWeight = cs.fontWeight;
        t.style.letterSpacing = cs.letterSpacing; t.style.textTransform = cs.textTransform;
        if (cs.color) t.style.color = cs.color;
        S.fontDone = true; S.layoutKey = null;
        log("font from SimBrief: " + cs.fontFamily + " " + cs.fontSize);
    }
    // keep the label on one line: shrink the font until it fits next to the icon
    function fitText() {
        var t = btn.querySelector(".vg-btxt"), ic = btn.querySelector("canvas");
        var room = btn.clientWidth - ic.offsetWidth - ic.offsetLeft * 2;
        for (var k = 0; k < 20 && room > 0 && t.scrollWidth > room; k++)
            t.style.fontSize = (parseFloat(getComputedStyle(t).fontSize) * 0.94) + "px";
    }

    // ---------- ICAO box (APT button) ----------
    function bindApt() {
        if (typeof OnInputFieldFocus === "function") {   // sim helpers: keys go to the field, not to the sim
            aptInput.addEventListener("focus", OnInputFieldFocus);
            aptInput.addEventListener("blur", OnInputFieldUnfocus);
        }
        // Enter may arrive as keydown, keypress or keyup only, or as a "change" (the sim can blur on Enter)
        var lastGo = 0;
        function go() { var t = Date.now(); if (t - lastGo < 400) return; lastGo = t; gotoIcao(aptInput.value); }
        function onKey(e) {
            e.stopPropagation();
            var k = e.keyCode || e.which;
            if (k === 13 || e.key === "Enter") { log("APT enter (" + e.type + ")"); go(); }
            else if ((k === 27 || e.key === "Escape") && e.type === "keydown") hideApt();
        }
        aptInput.addEventListener("keydown", onKey);
        aptInput.addEventListener("keypress", onKey);
        aptInput.addEventListener("keyup", onKey);
        aptInput.addEventListener("change", function () { if (aptBox.classList.contains("vg-show") && aptInput.value.length >= 3) go(); });
        aptInput.addEventListener("input", function () { aptInput.value = aptInput.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); aptBox.classList.remove("vg-bad"); });
    }
    function showApt() {
        if (aptBox.classList.contains("vg-show")) { hideApt(); return; }
        aptBox.classList.add("vg-show"); aptInput.value = ""; aptBox.classList.remove("vg-bad");
        loadAirports(function () { });
        setTimeout(function () { try { aptInput.focus(); } catch (e) { } }, 30);
    }
    function hideApt() {
        if (!aptBox) return;
        var was = aptBox.classList.contains("vg-show");
        aptBox.classList.remove("vg-show");
        if (was) { aptInput.value = ""; try { aptInput.blur(); } catch (e) { } }
    }
    function gotoIcao(q) {
        q = String(q || "").toUpperCase().trim();
        if (q.length < 3) { aptBox.classList.add("vg-bad"); return; }
        loadAirports(function () {
            var c = findAirport(q);
            if (!c) { aptBox.classList.add("vg-bad"); log("APT " + q + (AP ? ": not found" : ": airports.json not loaded")); return; }
            log("APT " + q + " -> " + c[0] + "," + c[1]);
            if (radar) radar.center(c[0], c[1], 13.5);
            hideApt();
        });
    }

    // airports index (data/airports.json): a = {IDENT: [lat, lon]}, x = {IATA/FAA/local code: IDENT}
    // A local file: loaded with its own request, never aborted with the feed requests, and a failure is
    // not cached (the next lookup retries). A request stuck for 5 s is replaced.
    var AP = null, apWait = null, apT = 0;
    function loadAirports(done) {
        if (AP) { done(); return; }
        var busy = apWait && Date.now() - apT < 5000;
        (apWait = apWait || []).push(done);
        if (busy) return;
        apT = Date.now();
        var x = new XMLHttpRequest();
        x.onreadystatechange = function () {
            if (x.readyState !== 4) return;
            var d = null;
            try { d = JSON.parse(x.responseText); } catch (e) { log("airports.json: " + (x.status || "") + " " + e.message); }
            if (d && d.a) AP = d;
            var w = apWait || []; apWait = null;
            for (var i = 0; i < w.length; i++) { try { w[i](); } catch (e) { log("APT error: " + e.message); } }
            if (radar) radar.invalidate();
        };
        try { x.open("GET", DATA + "airports.json", true); x.send(); }
        catch (e) { log("airports.json: " + e.message); var w = apWait; apWait = null; for (var i = 0; i < w.length; i++) w[i](); }
    }
    function findAirport(q) {
        if (!AP) return null;
        if (AP.a[q]) return AP.a[q];
        if (AP.x[q] && AP.a[AP.x[q]]) return AP.a[AP.x[q]];
        if (q.length === 3 && AP.a["K" + q]) return AP.a["K" + q];   // US 3-letter: SFO -> KSFO
        return null;
    }

    // ---------- what the radar reads ----------
    var gateCache = { key: "", val: null };
    function radarAirport() {
        if (!S.airport) return null;
        var ap = airportData(S.airport);
        if (ap) return ap;
        var c = findAirport(S.airport);
        if (c) return { c: c, p: [] };
        return null;
    }
    function gateState() {
        var ap = S.airport && airportData(S.airport);
        if (!ap || !S.pilots) return null;
        var key = S.airport + "|" + S.feedTime;
        if (gateCache.key !== key) {
            var o = occupancy(ap, groundPilots(ap));
            gateCache = { key: key, val: { ap: ap, occ: o.occ, spot: o.spot } };
        }
        return gateCache.val;
    }
    function parseT(s) { return s ? Date.parse(String(s).replace(/\.(\d{3})\d*Z$/, ".$1Z")) : NaN; }
    var radarApi = {
        pilots: function () { return S.pilots; },
        airport: radarAirport,
        type: typeOf,
        onApt: function () { showApt(); },
        // seconds since this pilot's position was reported, free of PC clock offset:
        // time since the feed arrived + how old the position already was in the feed
        age: function (p) {
            var a = (Date.now() - S.feedRecv) / 1000, d = (S.feedStamp - parseT(p.last_updated)) / 1000;
            if (isFinite(d) && d > 0) a += d;
            return isFinite(a) ? a : 0;
        }
    };
    function setAirport(icao) {
        if (S.airport === icao) return;
        S.airport = icao;
        S.centered = false;
        loadShard(icao, function () { refresh(true); });
        loadAirports(function () { refresh(true); });
        render();
    }
    function centerIfNeeded() {
        if (!radar || S.centered || !S.airport) return;
        if (radarAirport()) { radar.centerAirport(true); S.centered = true; }
    }
    function render() {
        if (!btn) return;
        layout();
        var st = S.feedError ? ("VATSIM: " + S.feedError) : (S.feedTime ? ("VATSIM " + S.feedTime + "Z") : "loading VATSIM...");
        if (status.textContent !== st) status.textContent = st;
    }

    // ---------- feed polling (only while the page is shown) ----------
    var timer = null, busy = false;
    function poll() {
        if (busy) return; busy = true;
        getJSON(FEED, function (err, d) {
            busy = false;
            if (err || !d || !d.pilots) { S.feedError = err ? err.message : "bad data"; log("feed: " + S.feedError); render(); return; }
            S.feedError = null;
            S.pilots = d.pilots;
            S.feedTime = d.general && d.general.update_timestamp ? String(d.general.update_timestamp).substr(11, 8) : "";
            S.feedRecv = Date.now(); S.feedStamp = parseT(d.general && d.general.update_timestamp);
            if (radar) radar.invalidate();
            refresh(false);
        });
    }
    var scanTimer = null;
    function start() {
        S.hidden = false;
        if (!scanTimer) scanTimer = setInterval(refresh, 1500);   // airport changes + re-fills by the sim
        if (radar && S.open) { radar.start(); radar.invalidate(); }
        if (timer) return; pollTick(); timer = setInterval(pollTick, POLL_MS);
    }
    // The feed (about 2 MB) is fetched every 15 s only while the radar is open. Collapsed: never in the
    // public build, every 60 s in the personal one (gate "TAKEN" labels in the dropdown).
    function feedAge() { return S.feedRecv ? Date.now() - S.feedRecv : Infinity; }
    function pollTick() {
        if (S.hidden) return;
        if (S.open || (HAS_GATES && feedAge() >= 60000 - 1000)) poll();
    }
    function stop() {
        S.hidden = true;
        if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
        if (timer) { clearInterval(timer); timer = null; }
        abortAll(); busy = false;
        if (radar) { radar.stop(); radar.freeTiles(); }   // give the map images back before a flight loads
        for (var k in S.shardWait) delete S.shardWait[k];   // shard loads were aborted: allow a retry later
    }

    S.refresh = refresh; S.poll = function () { poll(); };
    function init() {
        if (HAS_GATES) patch();
        buildBox();
        start();
        if (typeof Coherent !== "undefined" && Coherent.on) {
            Coherent.on("OnShow", function () { start(); });
            Coherent.on("StartHideView", function () { stop(); });
        }
        // stop as soon as the Fly button is used, before the engine starts loading the flight
        document.addEventListener("click", function (e) {
            var t = e.target;
            while (t && t !== document) { if (t.id === "Fly" || t.id === "Resume") { stop(); return; } t = t.parentNode; }
        }, true);
        window.addEventListener("unload", stop);
        log("loaded " + S.version);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
    setTimeout(buildBox, 2000);
})();