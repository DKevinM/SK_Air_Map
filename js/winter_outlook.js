// =====================================================
// WINTER STORM OUTLOOK (2026-12-23, Kevin: "in the summer we have thunderstorm outlook - in the winter we should
// make this snow storm outlook"). ECCC has no winter outlook product, so the server builds one every 3 h from the
// HRDPS 2.5 km model (scripts/winter_outlook/build_winter_outlook.py on dklinux): snow expected in the next 24 h,
// areas with a 40%+ chance of blowing snow, and areas with a 30%+ chance of freezing rain.
// map.js uses this in place of the Thunderstorm Outlook from Oct 15 to Apr 30 (same checkbox spot).
// The season test (window.inWinterSeason, ?season=winter|summer to force) lives in map.js, which loads this file.
// Same file in LiveMap and SK_Air_Map.
// =====================================================
(function () {
  const URL_ = "https://status.krmenvironmental.com/data/winter_outlook.geojson";
  const TZ = () => window.AB_TZ || window.SK_TZ || "Etc/GMT+6";

  const SNOW = { 2: "#c6dbef", 5: "#6baed6", 10: "#2171b5", 20: "#08306b" };
  const style = f => {
    const p = f.properties || {};
    if (p.kind === "snow") return { color: SNOW[p.band] || "#6baed6", weight: 0.6, fillColor: SNOW[p.band] || "#6baed6", fillOpacity: 0.3 };
    if (p.kind === "blowing_snow") return { color: "#7b3294", weight: 2, dashArray: "7 4", fillColor: "#7b3294", fillOpacity: 0.05 };
    return { color: "#e7298a", weight: 2.4, dashArray: "2 5", fillColor: "#e7298a", fillOpacity: 0.08 };
  };
  const when = s => new Date(s).toLocaleString("en-CA", { timeZone: TZ(), weekday: "short", hour: "numeric", minute: "2-digit" });

  // point in (multi)polygon, ray casting
  function inRing(x, y, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function inGeom(x, y, g) {
    const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    return polys.some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));
  }

  let legend = null;
  function makeLegend(map, meta) {
    legend = L.control({ position: "bottomright" });
    legend.onAdd = function () {
      const d = L.DomUtil.create("div", "wo-legend");
      d.style.cssText = "background:#fff;padding:6px 9px;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.3);font:12px/1.4 sans-serif;max-width:230px";
      const sw = (c, o) => `<span style="display:inline-block;width:14px;height:10px;background:${c};opacity:${o};margin-right:5px;vertical-align:middle"></span>`;
      const ln = (c, dash) => `<span style="display:inline-block;width:18px;border-top:2.5px ${dash} ${c};margin-right:4px;vertical-align:middle"></span>`;
      d.innerHTML = `<b>Winter Storm Outlook</b><br><small>${meta ? when(meta.valid_from) + " – " + when(meta.valid_to) : ""}</small><br>` +
        `Snow, next 24 h (about):<br>` +
        `${sw(SNOW[2], .55)}2–5 cm ${sw(SNOW[5], .65)}5–10 cm<br>${sw(SNOW[10], .75)}10–20 cm ${sw(SNOW[20], .85)}over 20 cm<br>` +
        `${ln("#7b3294", "dashed")}Blowing snow likely<br>${ln("#e7298a", "dotted")}Freezing rain possible<br>` +
        `<small style="color:#666">Environment Canada HRDPS model</small>`;
      L.DomEvent.disableClickPropagation(d);
      return d;
    };
    return legend;
  }

  window.loadWinterOutlook = function (group, map) {
    let meta = null, data = null;
    const tip = L.tooltip({ sticky: true, direction: "top", className: "wo-tip" });

    function content(latlng) {
      const x = latlng.lng, y = latlng.lat, here = data.features.filter(f => inGeom(x, y, f.geometry));
      const snow = here.filter(f => f.properties.kind === "snow").sort((a, b) => b.properties.band - a.properties.band)[0];
      const blow = here.find(f => f.properties.kind === "blowing_snow");
      const frz = here.find(f => f.properties.kind === "freezing_rain");
      let h = `<b>Winter Storm Outlook</b><br><small>${when(meta.valid_from)} – ${when(meta.valid_to)}</small><br>`;
      h += snow ? `Snow: about <b>${snow.properties.label}</b> in the next 24 h` +
        (snow.properties.band >= 20 && snow.properties.max ? ` <small>(up to ~${Math.round(snow.properties.max)} cm in places)</small>` : "") + "<br>"
        : `Snow: under 2 cm<br>`;
      if (blow) h += `<b style="color:#7b3294">Blowing snow likely</b>: up to ${Math.round(blow.properties.max)}% chance<br>`;
      if (frz) h += `<b style="color:#e7298a">Freezing rain possible</b>: up to ${Math.round(frz.properties.max)}% chance<br>`;
      return h + `<small style="color:#666">About 1 cm of snow per 1 mm of water. Model run ${when(meta.model_run)}</small>`;
    }

    function draw() {
      return fetch(URL_ + "?t=" + Math.floor(Date.now() / 600000), { cache: "no-store" })
        .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(doc => {
          meta = doc.properties || {};
          group.clearLayers();
          if (new Date(meta.valid_to) < new Date()) { console.warn("Winter outlook is out of date:", meta.valid_to); return; }
          data = doc;
          // snow bands first (low to high), then blowing snow / freezing rain outlines on top
          const order = f => (f.properties.kind === "snow" ? 0 : 100) + (f.properties.band || 0);
          const feats = doc.features.slice().sort((a, b) => order(a) - order(b));
          const gj = L.geoJSON({ type: "FeatureCollection", features: feats }, { style });
          gj.on("mousemove", e => { tip.setLatLng(e.latlng).setContent(content(e.latlng)); if (!map.hasLayer(tip)) tip.addTo(map); });
          gj.on("mouseout", () => map.removeLayer(tip));
          group.addLayer(gj);
          if (legend && map.hasLayer(group)) { map.removeControl(legend); makeLegend(map, meta).addTo(map); }
        })
        .catch(err => console.error("Winter outlook failed:", err));
    }

    map.on("overlayadd", e => { if (e.layer === group) { if (legend) map.removeControl(legend); makeLegend(map, meta).addTo(map); } });
    map.on("overlayremove", e => { if (e.layer === group) { if (legend) map.removeControl(legend); legend = null; map.removeLayer(tip); } });
    draw();
    setInterval(draw, 60 * 60 * 1000);   // wall maps stay open for days; the file is rebuilt every 3 h
  };
})();
