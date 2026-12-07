/* Lightweight VATSIM radar canvas for the MSFS 2020 world map box (ES5-ish, Coherent GT safe).
 * Lessons from Clearway Radar: canvas shows at its own pixel size (set width/height attributes = screen px),
 * font family "Roboto-Regular", never let a rAF frame throw, old tile Images can lose pixels (check width). */
(function () {
    "use strict";
    var PI = Math.PI;
    // credit: Esri's attribution rules ("Powered by Esri" + the service's copyrightText, always visible
    // at the bottom of the map). Check the copyrightText again from time to time: providers change.
    var LAYERS = {
        sat: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", max: 18, dim: 0.45,
               credit: "Powered by Esri | Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community" },
        dark: { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", max: 16, dim: 0,
                credit: "Powered by Esri | Esri, HERE, Garmin, © OpenStreetMap contributors, and the GIS user community" }
    };
    function lon2x(lon, z) { return (lon + 180) / 360 * 256 * Math.pow(2, z); }
    function lat2y(lat, z) {
        lat = Math.max(-85, Math.min(85, lat));
        var s = Math.sin(lat * PI / 180);
        return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * PI)) * 256 * Math.pow(2, z);
    }
    function x2lon(x, z) { return x / (256 * Math.pow(2, z)) * 360 - 180; }
    function y2lat(y, z) { var n = PI - 2 * PI * y / (256 * Math.pow(2, z)); return 180 / PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); }

    // Wingspans (m) of common types, for drawing ground traffic at true size. Others: by wake category.
    var SPAN = {
        A318: 34.1, A319: 35.8, A320: 35.8, A321: 35.8, A19N: 35.8, A20N: 35.8, A21N: 35.8, BCS1: 35.1, BCS3: 35.1,
        A306: 44.8, A30B: 44.8, A310: 43.9, A332: 60.3, A333: 60.3, A338: 64, A339: 64, A343: 60.3, A346: 63.5,
        A359: 64.75, A35K: 64.75, A388: 79.75, A400: 42.4, A124: 73.3, A225: 88.4,
        B712: 28.4, B736: 34.3, B737: 34.3, B738: 35.8, B739: 35.8, B37M: 35.9, B38M: 35.9, B39M: 35.9, B3XM: 35.9,
        B752: 38, B753: 38, B762: 47.6, B763: 47.6, B764: 51.9, B772: 60.9, B77L: 64.8, B77W: 64.8, B778: 71.8, B779: 71.8,
        B788: 60.1, B789: 60.1, B78X: 60.1, B742: 59.6, B743: 59.6, B744: 64.4, B748: 68.4, MD11: 51.7, DC10: 50.4,
        MD82: 32.9, MD83: 32.9, MD88: 32.9, MD90: 32.9, E170: 26, E175: 26, E190: 28.7, E195: 28.7, E290: 33.7, E295: 33.7,
        CRJ2: 21.2, CRJ7: 23.2, CRJ9: 24.9, CRJX: 26.2, AT72: 27, AT76: 27.1, AT45: 24.6, DH8D: 28.4, DH8A: 25.9, SF34: 21.4,
        RJ1H: 26.3, B463: 26.3, F100: 28.1, F70: 28.1, C130: 40.4, C30J: 40.4, C17: 51.8, K35R: 39.9,
        GLEX: 28.7, GL5T: 28.7, GL7T: 31.7, GLF6: 30.4, GLF5: 28.5, CL35: 19.5, CL60: 19.6, C68A: 22, E55P: 15.9, E545: 20,
        C25B: 15.5, C510: 13.2, C56X: 17.2, LJ45: 14.6, PC12: 16.3, PC24: 17, C208: 15.9, TBM9: 12.8, TBM8: 12.8,
        B350: 17.7, BE20: 16.6, BE58: 11.5, BE36: 10.2, C172: 11, C152: 10.1, C182: 11, PA28: 10.7, P28A: 10.7,
        SR22: 11.7, SR20: 11.7, DA40: 11.9, DA42: 13.4, DA62: 14.6, PA34: 11.9
    };
    var WAKE_SPAN = { L: 11, M: 34, H: 62, J: 80 };
    function spanOf(v, type) {
        if (SPAN[type]) return SPAN[type];
        var a = v.flight_plan && v.flight_plan.aircraft, m = a && /^[^\/]+\/([LMHJ])/.exec(a);
        return WAKE_SPAN[m ? m[1] : "M"];
    }

    function Radar(container, api) {
        this.api = api; this.c = container;
        this.lat = 48; this.lon = 5; this.z = 4;
        this.layer = "sat"; this.tiles = {}; this.tileCount = 0; this.tileFails = 0;
        this.sel = null; this.hits = []; this.dirty = true; this.running = false;
        this.cv = document.createElement("canvas"); this.cv.className = "vg-canvas";
        container.appendChild(this.cv);
        this.ctx = this.cv.getContext("2d");
        this.buildControls();
        this.bindMouse();
        this.resize();
    }
    var R = Radar.prototype;

    R.buildControls = function () {
        var self = this, bar = document.createElement("div");
        bar.className = "vg-ctrl";
        function btn(txt, fn, title) {
            var b = document.createElement("div"); b.className = "vg-cbtn"; b.textContent = txt;
            b.addEventListener("click", function (e) { e.stopPropagation(); fn(b); });
            b.addEventListener("mousedown", function (e) { e.stopPropagation(); });
            bar.appendChild(b); return b;
        }
        btn("+", function () { self.zoomAt(1, self.W / 2, self.H / 2); });
        btn("-", function () { self.zoomAt(-1, self.W / 2, self.H / 2); });
        btn("APT", function () { if (self.api.onApt) self.api.onApt(); else self.centerAirport(true); });
        btn("MAP", function (b) { self.layer = self.layer === "sat" ? "dark" : "sat"; b.textContent = self.layer === "sat" ? "MAP" : "SAT"; self.invalidate(); });
        this.c.appendChild(bar);
    };

    R.resize = function () {
        var w = Math.max(100, Math.round(this.c.clientWidth || window.innerHeight * 0.41));
        var h = Math.max(100, Math.round(this.c.clientHeight || window.innerHeight * 0.28));
        if (w !== this.W || h !== this.H) { this.W = w; this.H = h; this.cv.width = w; this.cv.height = h; this.invalidate(); }
        this.fs = Math.max(10, Math.round(window.innerHeight * 0.0125));
    };

    R.centerAirport = function (force) {
        var ap = this.api.airport();
        if (!ap) return;
        this.lat = ap.c[0]; this.lon = ap.c[1];
        if (force || this.z < 13) this.z = 14.3;
        this.sel = null; this.invalidate();
    };
    R.center = function (lat, lon, z) { this.lat = lat; this.lon = lon; if (z) this.z = z; this.invalidate(); };

    R.zoomAt = function (d, sx, sy) {
        var nz = Math.max(2, Math.min(18, this.z + d));
        if (nz === this.z) return;
        // keep the point under the cursor fixed
        var wx = lon2x(this.lon, this.z) + (sx - this.W / 2), wy = lat2y(this.lat, this.z) + (sy - this.H / 2);
        var k = Math.pow(2, nz - this.z);
        this.lon = x2lon(wx * k - (sx - this.W / 2), nz);
        this.lat = y2lat(wy * k - (sy - this.H / 2), nz);
        this.z = nz; this.invalidate();
    };

    R.bindMouse = function () {
        var self = this, cv = this.cv, drag = null;
        function pos(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
        cv.addEventListener("mousedown", function (e) {
            if (e.button !== undefined && e.button !== 0) return;
            var p = pos(e);
            drag = { x: p.x, y: p.y, wx: lon2x(self.lon, self.z), wy: lat2y(self.lat, self.z), moved: false };
            e.preventDefault(); e.stopPropagation();
        });
        document.addEventListener("mousemove", function (e) {
            if (!drag) return;
            var p = pos(e), dx = p.x - drag.x, dy = p.y - drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
            if (drag.moved) {
                self.lon = x2lon(drag.wx - dx, self.z);
                self.lat = y2lat(drag.wy - dy, self.z);
                self.invalidate();
            }
        });
        document.addEventListener("mouseup", function (e) {
            if (!drag) return;
            var d = drag; drag = null;
            if (!d.moved) { var p = pos(e); self.click(p.x, p.y); }
        });
        function wheel(e) {
            var dy = e.deltaY !== undefined ? e.deltaY : -(e.wheelDelta || 0);
            if (!dy) return;
            var p = pos(e);
            self.zoomAt(dy < 0 ? 0.5 : -0.5, p.x, p.y);
            e.preventDefault(); e.stopPropagation();
        }
        cv.addEventListener("wheel", wheel);
        cv.addEventListener("mousewheel", wheel);
    };

    R.click = function (x, y) {
        var best = null, bd = 1e9;
        for (var i = 0; i < this.hits.length; i++) {   // inside the icon (big ground planes) or within 14 px
            var h = this.hits[i], d = (h.x - x) * (h.x - x) + (h.y - y) * (h.y - y), r = Math.max(14, h.r || 0);
            if (d <= r * r && d < bd) { bd = d; best = h; }
        }
        this.sel = best ? { kind: best.kind, id: best.id } : null;
        this.invalidate();
    };

    R.invalidate = function () { this.dirty = true; };
    R.start = function () {
        if (this.running) return;
        this.running = true;
        var self = this;
        function frame() {
            if (!self.running) return;
            requestAnimationFrame(frame);   // schedule first: a throwing draw must not stop the loop
            if (!self.dirty) return;
            self.dirty = false;
            try { self.draw(); } catch (e) { self.lastError = e.message; }
        }
        requestAnimationFrame(frame);
        // planes move between 15 s feed updates (dead reckoning): redraw twice a second
        this.tick = setInterval(function () { self.invalidate(); }, 500);
    };
    R.stop = function () { this.running = false; if (this.tick) { clearInterval(this.tick); this.tick = null; } };

    // where a pilot is now: reported position moved along heading at ground speed for the time since the
    // report (max 45 s, only when moving at 5 kt or more)
    var KT = 0.514444, MLAT = 111320;
    R.livePos = function (v) {
        var gs = v.groundspeed || 0;
        if (gs < 5 || !this.api.age) return { lat: v.latitude, lon: v.longitude };
        var t = Math.min(45, Math.max(0, this.api.age(v))), d = gs * KT * t, h = (v.heading || 0) * PI / 180;
        return { lat: v.latitude + d * Math.cos(h) / MLAT, lon: v.longitude + d * Math.sin(h) / (MLAT * Math.cos(v.latitude * PI / 180)) };
    };

    // ---------- tiles ----------
    R.tile = function (z, x, y) {
        var key = this.layer + "/" + z + "/" + x + "/" + y, t = this.tiles[key], self = this;
        if (t) { t.used = Date.now(); return t; }
        if (this.tileCount > 120) this.prune(80);   // a 256 px tile is 256 KB decoded: cap about 30 MB
        var img = new Image();
        t = this.tiles[key] = { img: img, ok: false, used: Date.now() };
        this.tileCount++;
        img.onload = function () { t.ok = true; self.invalidate(); };
        img.onerror = function () { t.failed = true; self.tileFails++; };
        img.src = LAYERS[this.layer].url.replace("{z}", z).replace("{x}", x).replace("{y}", y);
        return t;
    };
    R.prune = function (keep) {
        var arr = [], k;
        for (k in this.tiles) arr.push([k, this.tiles[k].used]);
        arr.sort(function (a, b) { return a[1] - b[1]; });
        for (var i = 0; i < arr.length - keep; i++) {
            var t = this.tiles[arr[i][0]];
            t.img.onload = t.img.onerror = null;   // dropped: the engine can free the decoded image
            delete this.tiles[arr[i][0]]; this.tileCount--;
        }
    };
    R.freeTiles = function () { this.prune(0); this.tileCount = 0; };
    function usable(t) { return t && t.ok && t.img.width > 0; }

    R.drawTiles = function (ctx) {
        var L = LAYERS[this.layer], tz = Math.max(2, Math.min(L.max, Math.round(this.z)));
        var scale = Math.pow(2, this.z - tz), cx = lon2x(this.lon, tz), cy = lat2y(this.lat, tz), n = Math.pow(2, tz);
        var x0 = Math.floor((cx - this.W / 2 / scale) / 256), x1 = Math.floor((cx + this.W / 2 / scale) / 256);
        var y0 = Math.max(0, Math.floor((cy - this.H / 2 / scale) / 256)), y1 = Math.min(n - 1, Math.floor((cy + this.H / 2 / scale) / 256));
        for (var ty = y0; ty <= y1; ty++) for (var tx = x0; tx <= x1; tx++) {
            var sx = Math.floor((tx * 256 - cx) * scale + this.W / 2), sy = Math.floor((ty * 256 - cy) * scale + this.H / 2);
            var ex = Math.floor(((tx + 1) * 256 - cx) * scale + this.W / 2), ey = Math.floor(((ty + 1) * 256 - cy) * scale + this.H / 2);
            var wx = ((tx % n) + n) % n, t = this.tile(tz, wx, ty);
            try {
                if (usable(t)) { ctx.drawImage(t.img, sx, sy, ex - sx, ey - sy); continue; }
                // parent tile as placeholder
                var p = this.tiles[this.layer + "/" + (tz - 1) + "/" + (wx >> 1) + "/" + (ty >> 1)];
                if (usable(p)) ctx.drawImage(p.img, (wx & 1) * 128, (ty & 1) * 128, 128, 128, sx, sy, ex - sx, ey - sy);
            } catch (e) { }
        }
        if (L.dim) { ctx.fillStyle = "rgba(0,0,0," + L.dim + ")"; ctx.fillRect(0, 0, this.W, this.H); }
    };

    // ---------- drawing ----------
    R.toScreen = function (lat, lon) {
        return { x: lon2x(lon, this.z) - this.cxw + this.W / 2, y: lat2y(lat, this.z) - this.cyw + this.H / 2 };
    };
    function planePath(ctx, s) {
        ctx.beginPath();
        ctx.moveTo(0, -s); ctx.lineTo(s * 0.18, -s * 0.35); ctx.lineTo(s, s * 0.1); ctx.lineTo(s, s * 0.3);
        ctx.lineTo(s * 0.18, s * 0.05); ctx.lineTo(s * 0.12, s * 0.65); ctx.lineTo(s * 0.4, s * 0.9); ctx.lineTo(s * 0.4, s);
        ctx.lineTo(0, s * 0.88); ctx.lineTo(-s * 0.4, s); ctx.lineTo(-s * 0.4, s * 0.9); ctx.lineTo(-s * 0.12, s * 0.65);
        ctx.lineTo(-s * 0.18, s * 0.05); ctx.lineTo(-s, s * 0.3); ctx.lineTo(-s, s * 0.1); ctx.lineTo(-s * 0.18, -s * 0.35);
        ctx.closePath();
    }
    function label(ctx, txt, x, y, color) {
        ctx.fillStyle = "rgba(0,0,0,0.75)"; ctx.fillText(txt, x + 1, y + 1);
        ctx.fillStyle = color; ctx.fillText(txt, x, y);
    }

    R.draw = function () {
        this.resize();
        var ctx = this.ctx, W = this.W, H = this.H, fs = this.fs, z = this.z, i;
        this.cxw = lon2x(this.lon, z); this.cyw = lat2y(this.lat, z);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = "#0d1117"; ctx.fillRect(0, 0, W, H);
        this.drawTiles(ctx);
        this.hits = [];
        ctx.font = fs + "px Roboto-Regular"; ctx.textAlign = "center"; ctx.textBaseline = "middle";

        // traffic only: gates are left to the sim's own map

        // planes
        var pilots = this.api.pilots() || [], showGround = z >= 11, labels = z >= 7;
        var nw = { lat: y2lat(this.cyw - H / 2 - 20, z), lon: x2lon(this.cxw - W / 2 - 20, z) };
        var se = { lat: y2lat(this.cyw + H / 2 + 20, z), lon: x2lon(this.cxw + W / 2 + 20, z) };
        var vis = [];
        for (i = 0; i < pilots.length; i++) {
            var pl = pilots[i];
            if (pl.latitude > nw.lat || pl.latitude < se.lat) continue;
            if (nw.lon <= se.lon ? (pl.longitude < nw.lon || pl.longitude > se.lon) : (pl.longitude < nw.lon && pl.longitude > se.lon)) continue;
            var ground = pl.groundspeed < 40;
            if (ground && !showGround) continue;
            vis.push(pl);
        }
        if (vis.length > 120) labels = false;
        var size = Math.max(6, Math.min(13, fs * (z >= 14 ? 0.95 : 0.7))), selSeen = false, tagList = [];
        // metres per screen pixel here (Web Mercator, 256 px tiles): ground planes are drawn at true wingspan
        var mpp = 156543.034 * Math.cos(this.lat * PI / 180) / Math.pow(2, z);
        for (i = 0; i < vis.length; i++) {
            var v = vis[i], lp = this.livePos(v), sp = this.toScreen(lp.lat, lp.lon), isSel = this.sel && this.sel.kind === "plane" && this.sel.id === v.callsign;
            var gnd = v.groundspeed < 40;
            var s = gnd ? Math.max(4, spanOf(v, this.api.type(v)) / 2 / mpp) : size;   // icon half-span in px
            ctx.save(); ctx.translate(sp.x, sp.y); ctx.rotate((v.heading || 0) * PI / 180);
            planePath(ctx, s);
            ctx.fillStyle = isSel ? "#ffffff" : (gnd ? "#ffd166" : "#4cc9f0"); ctx.fill();
            ctx.strokeStyle = "rgba(0,0,0,0.8)"; ctx.lineWidth = 1; ctx.stroke();
            ctx.restore();
            this.hits.push({ kind: "plane", id: v.callsign, x: sp.x, y: sp.y, r: s });
            if (isSel) { selSeen = true; tagList.unshift({ v: v, x: sp.x, y: sp.y, gnd: gnd, sel: true, s: s }); }
            else if (labels) tagList.push({ v: v, x: sp.x, y: sp.y, gnd: gnd, sel: false, s: s });
        }
        if (this.sel && !selSeen) this.sel = null;   // selection left the view / feed
        this.drawTags(ctx, tagList, size);

        // map credit: a see-through strip along the bottom, text shrunk to fit the width
        var cr = LAYERS[this.layer].credit, cfs = Math.max(7, Math.round(fs * 0.55));
        if (this.tileFails > 20 && this.tileCount - this.tileFails < 5) cr = "map tiles not loading | " + cr;
        ctx.font = cfs + "px Roboto-Regular";
        while (cfs > 6 && ctx.measureText(cr).width > W - 10) { cfs--; ctx.font = cfs + "px Roboto-Regular"; }
        var sh = Math.round(cfs * 1.4);
        this.creditH = sh;
        ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(0, H - sh, W, sh);
        ctx.textAlign = "right"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#d0d0d0"; ctx.fillText(cr, W - 5, H - sh / 2);
        ctx.textBaseline = "alphabetic";
    };

    // Tags in Clearway's format: line 1 CALLSIGN (bold, white) + TYPE (light grey); line 2 DEP-ARR
    // (grey), only when airborne. Each tag sits on a see-through dark box, beside the plane: right,
    // left, above or below, whichever is free. The selected plane is always tagged, callsign in blue.
    R.drawTags = function (ctx, list, size) {
        if (!list.length) return;
        var fs = Math.max(10, Math.round(this.fs * 0.9)), lh = Math.round(fs * 1.12), pad = Math.max(2, Math.round(fs * 0.25));
        var BOLD = fs + "px Roboto-Bold", REG = fs + "px Roboto-Regular", placed = [];
        function free(x, y, w, h) {
            for (var j = 0; j < placed.length; j++) {
                var r = placed[j];
                if (x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]) return false;
            }
            return true;
        }
        ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        for (var i = 0; i < list.length; i++) {
            var t = list[i], v = t.v, fp = v.flight_plan || {};
            var cs = v.callsign, typ = "  " + this.api.type(v);
            var l2 = (!t.gnd && (fp.departure || fp.arrival)) ? (fp.departure || "?") + "-" + (fp.arrival || "?") : "";
            ctx.font = BOLD; var wCs = ctx.measureText(cs).width;
            ctx.font = REG; var wTyp = ctx.measureText(typ).width, wL2 = l2 ? ctx.measureText(l2).width : 0;
            var w = Math.ceil(Math.max(wCs + wTyp, wL2)) + pad * 2, h = (l2 ? lh * 2 : lh) + pad * 2;
            var off = Math.min(t.s || size, 60) + 4, spots = [[off, -h / 2], [-off - w, -h / 2], [-w / 2, -off - h], [-w / 2, off]];
            for (var k = 0; k < spots.length; k++) {
                var bx = Math.round(t.x + spots[k][0]), by = Math.round(t.y + spots[k][1]);
                if (!t.sel && !free(bx, by, w, h)) continue;
                placed.push([bx, by, w, h]);
                ctx.fillStyle = t.sel ? "rgba(10,30,42,0.8)" : "rgba(10,30,42,0.55)";
                ctx.fillRect(bx, by, w, h);
                var base = by + pad + Math.round(lh * 0.82);
                ctx.font = BOLD; ctx.fillStyle = t.sel ? "#4fd1ff" : "#ffffff"; ctx.fillText(cs, bx + pad, base);
                ctx.font = REG; ctx.fillStyle = "#c9d4e0"; ctx.fillText(typ, bx + pad + wCs, base);
                if (l2) { ctx.fillStyle = "#a9b8c9"; ctx.fillText(l2, bx + pad, base + lh); }
                break;
            }
        }
    };

    window.VGRadar = {
        create: function (container, api) { return new Radar(container, api); },
        icon: function (cv, colour) {   // small plane for the collapsed button
            var c = cv.getContext("2d"), s = cv.width / 2;
            c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
            c.translate(s, s); c.rotate(PI / 4);
            planePath(c, s * 0.92); c.fillStyle = colour; c.fill();
        }
    };
})();
