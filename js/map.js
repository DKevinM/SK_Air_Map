window.initMap = function(){
  const mapDiv = document.getElementById("map");
  if(!mapDiv) return console.error("No #map div found");
  if(window.map instanceof L.Map) return;
  const cfg = window.APP_CONFIG || {};
  const map = L.map(mapDiv, { minZoom: cfg.minZoom || 5, maxZoom: cfg.maxZoom || 18 });
  if(cfg.center && cfg.zoom) map.setView(cfg.center, cfg.zoom); else map.fitBounds(cfg.bounds || [[48.9,-110.1],[60.1,-101.3]]);
  window.map = map;
  const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom:18}).addTo(map);
  const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {attribution:"Tiles © Esri", maxZoom:19});
  const legend = L.control({position:"bottomright"});
  legend.onAdd = function(){ const img=L.DomUtil.create("img"); img.src="images/aqhi_legend.png"; img.style.width="275px"; return img; };
  legend.addTo(map);
  window.layers = {
  
    stations: L.layerGroup().addTo(map),
    click: L.layerGroup().addTo(map),
    purpleair: L.layerGroup().addTo(map),

    sk_current: L.layerGroup().addTo(map),
    sk_forecast: L.layerGroup(),

    regina_current: L.layerGroup(),
    regina_forecast: L.layerGroup(),

    airshed: L.layerGroup(),
  
    weather_radar: L.layerGroup(),
    weather_wind_u: L.layerGroup(),
    wind_anim: window.createWindAnimLayer ? window.createWindAnimLayer() : L.layerGroup(),
    weather_lightning: L.layerGroup(),
    weather_thunderstorm: L.layerGroup(),
  
    firesmoke: L.layerGroup(),
  
  };
  window.layers.weather_radar.addLayer(L.tileLayer.wms("https://geo.weather.gc.ca/geomet/?lang=en", {layers:"RADAR_1KM_RRAI",format:"image/png",transparent:true,opacity:0.85}));
  window.layers.weather_wind_u.addLayer(L.tileLayer.wms("https://geo.weather.gc.ca/geomet/?lang=en", {layers:"HRDPS.CONTINENTAL_UU",format:"image/png",transparent:true,opacity:0.7}));
  window.layers.weather_lightning.addLayer(L.tileLayer.wms("https://geo.weather.gc.ca/geomet/?lang=en", {layers:"Lightning_2.5km_Density",format:"image/png",transparent:true,opacity:0.85}));

  // =====================================================
  // THUNDERSTORM OUTLOOK (ECCC GEOJSON) in summer / WINTER STORM OUTLOOK Oct 15 - Apr 30
  // =====================================================
  // 2026-12-23 (Kevin): same as LiveMap - the thunderstorm outlook is empty all winter, so the same checkbox becomes a
  // Winter Storm Outlook (snow next 24 h, blowing snow, freezing rain from HRDPS) - see js/winter_outlook.js.
  window.inWinterSeason = window.inWinterSeason || function () {
    const q = new URLSearchParams(location.search).get("season");
    if (q === "winter") return true;
    if (q === "summer") return false;
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Regina", month: "numeric", day: "numeric" }).formatToParts(new Date());
    const mo = +parts.find(p => p.type === "month").value, dy = +parts.find(p => p.type === "day").value;
    return mo >= 11 || mo <= 4 || (mo === 10 && dy >= 15);
  };
  const winterSeason = window.inWinterSeason();
  if (winterSeason) {
    window.SK_TZ = window.SK_TZ || "America/Regina";
    const s = document.createElement("script");
    s.src = "js/winter_outlook.js?v=20261223a";
    s.onload = () => window.loadWinterOutlook && window.loadWinterOutlook(window.layers.weather_thunderstorm, map);
    s.onerror = () => console.error("Winter outlook script failed to load");
    document.head.appendChild(s);
  }

  (winterSeason ? Promise.reject("winter") : fetch("https://api.weather.gc.ca/collections/thunderstorm_outlook/items?f=json"))
    .then(r => r.json())
    .then(data => {
  
      const thunder = L.geoJSON(data, {
  
        filter: function(feature) {
          return true;
        },
  
        style: function(feature) {
  
          const p = feature.properties || {};
          const type = (p.product_type || "").toUpperCase();
  
          let color = "#ffff00";
  
          if (type.includes("PASPC")) color = "#ff8800";
          else if (type.includes("PSPC")) color = "#ff0000";
          else if (type.includes("OSPC")) color = "#ffcc00";
          else if (type.includes("ASPC")) color = "#ffaa00";
  
          return {
            color: color,
            fillColor: color,
            fillOpacity: 0.08,
            weight: 1.5,
            dashArray: "4 4"
          };
        },
  
        onEachFeature: function(feature, layer) {
  
          const p = feature.properties || {};
  
          layer.bindTooltip(`
            <b>Thunderstorm Outlook</b><br>
            Outlook Region: ${p.product_sub_type || "-"}<br>
            Issued: ${p.publication_datetime || "-"}<br>
            Expires: ${p.expiration_datetime || "-"}
          `, {
            sticky: true,
            direction: "top"
          });
        }
  
      });
  
      window.layers.weather_thunderstorm.addLayer(thunder);
  
    })
    .catch(err => {
      if (err === "winter") return;   // winter: the Winter Storm Outlook fills this layer instead
      console.error("Thunderstorm outlook failed:", err);
    });

  
  // FireSmoke: one PNG overlay + click-to-pick-a-time, same as AB LiveMap
  // (window.loadFireSmokeCombined in render.js). Skipped off-season.
  if (window.loadFireSmokeCombined) window.loadFireSmokeCombined();

  // FireSmoke PM2.5 legend - same stops as LiveMap/js/map.js, which match
  // the colour ramp baked into AB_datapull's firesmoke_*.png. Hidden until
  // the FireSmoke layer is switched on; not built off-season.
  const smokeSeason = window.inSmokeSeason?.() !== false;
  let smokeLegend = null;
  if (smokeSeason && (cfg.overlays || ["firesmoke"]).some(o => o.startsWith("firesmoke"))) {
    smokeLegend = L.DomUtil.create("div", "smoke-legend", map.getContainer());
    smokeLegend.style.display = "none";
    L.DomEvent.disableClickPropagation(smokeLegend);
    L.DomEvent.disableScrollPropagation(smokeLegend);
    const stops = [
      { value: "≥ 80",  color: "#a00000" },
      { value: "40",    color: "#e0432a" },
      { value: "20",    color: "#ff7b3c" },
      { value: "10",    color: "#ffb84c" },
      { value: "5",     color: "#ffde60" },
      { value: "1",     color: "#ddff92" },
      { value: "≤ 0.1", color: "#d2ffd2" }
    ];
    smokeLegend.innerHTML = `
      <div class="smoke-legend-title">PM2.5 Smoke<br>(&micro;g/m&sup3;)</div>
      <div class="smoke-legend-hour" id="smoke-legend-hour">Click on map to pick a time</div>
      ${stops.map(s => `
        <div class="smoke-legend-row">
          <span class="smoke-legend-swatch" style="background:${s.color}"></span>
          <span>${s.value}</span>
        </div>
      `).join("")}
    `;
    map.on("overlayadd", e => { if (e.name.startsWith("FireSmoke")) smokeLegend.style.display = "block"; });
    map.on("overlayremove", e => { if (e.name.startsWith("FireSmoke")) smokeLegend.style.display = "none"; });
  }



  // =====================================================
  // LOAD AQHI GRID OVERLAYS
  // =====================================================
  
  loadAQHIGrid(
    "https://raw.githubusercontent.com/DKevinM/SK_datapull/main/data/sk_current_blend.geojson",
    window.layers.sk_current
  );
  loadAQHIGrid(
    "https://raw.githubusercontent.com/DKevinM/SK_datapull/main/data/sk_forecast_3h_blend.geojson",
    window.layers.sk_forecast
  );
  loadAQHIGrid(
    "https://raw.githubusercontent.com/DKevinM/SK_datapull/main/data/regina_current_blend.geojson",
    window.layers.regina_current
  );
  loadAQHIGrid(
    "https://raw.githubusercontent.com/DKevinM/SK_datapull/main/data/regina_forecast_3h_blend.geojson",
    window.layers.regina_forecast
  );

  loadAirshedStations(
    "https://raw.githubusercontent.com/DKevinM/SK_datapull/main/data/sk_airshed_current.geojson",
    window.layers.airshed
  );



  
  // =====================================================
  // AQHI GRID LOADER
  // =====================================================
  
  function aqhiGridStyle(feature){
  
    return {
      fillColor: feature.properties.color || "#999999",
      fillOpacity: 0.75,
      weight: 0.3,
      color: "#333"
    };
  
  }
  
  // ---------------------------------------------------------------
  // Forecast freshness (Kevin 2026-12-28, same as Alberta's LiveMap fix of 2026-12-26).
  // The 3-hour forecast is not drawn when the job marked it unavailable, when the time it was
  // for has already passed, or (older files with no valid time) when it is over 3 h old.
  // A note shows at the bottom of the map while a forecast layer is on.
  // ---------------------------------------------------------------
  const skTime = iso => {
    const d = new Date(iso);
    if (isNaN(d)) return "unknown";
    return d.toLocaleString("en-CA", { timeZone: "America/Regina", month: "short", day: "numeric",
                                       hour: "numeric", minute: "2-digit" }) + " CST";
  };
  function forecastProblem(data){
    if (!data) return "3-hour AQHI forecast could not be loaded.";
    if (data.unavailable)
      return `3-hour AQHI forecast unavailable since ${skTime(data.since_utc)}. It can't be made from current ` +
             `Saskatchewan readings right now, so none is shown. Current readings are not affected.`;
    if (data.valid_utc && Date.now() > Date.parse(data.valid_utc))
      return `3-hour AQHI forecast is out of date (it was for ${skTime(data.valid_utc)}), so none is shown. ` +
             `Current readings are not affected.`;
    const gen = data.generated_utc || (data.features && data.features[0] && data.features[0].properties.generated_utc);
    if (!data.valid_utc && gen && Date.now() - Date.parse(gen) > 3 * 3600e3)
      return `3-hour AQHI forecast is out of date (made ${skTime(gen)}), so none is shown. Current readings are not affected.`;
    return null;
  }
  const fcNote = { text: null, dismissed: false, el: null };
  function forecastLayerOn(){
    return map.hasLayer(window.layers.sk_forecast) || map.hasLayer(window.layers.regina_forecast);
  }
  function showForecastNote(){
    if (!fcNote.el) {
      fcNote.el = L.DomUtil.create("div", "", mapDiv);
      fcNote.el.id = "sk-forecast-unavailable-note";
      Object.assign(fcNote.el.style, { position: "absolute", bottom: "28px", left: "50%", transform: "translateX(-50%)",
        zIndex: 1000, maxWidth: "460px", background: "rgba(255,255,255,0.95)", border: "1px solid #b08900",
        borderLeft: "5px solid #b08900", borderRadius: "4px", padding: "8px 30px 8px 10px", font: "13px/1.35 sans-serif",
        boxShadow: "0 1px 4px rgba(0,0,0,0.3)" });
      L.DomEvent.disableClickPropagation(fcNote.el);
    }
    const visible = fcNote.text && !fcNote.dismissed && forecastLayerOn();
    fcNote.el.style.display = visible ? "block" : "none";
    if (visible) {
      fcNote.el.innerHTML = "";
      const t = document.createElement("span"); t.textContent = fcNote.text; fcNote.el.appendChild(t);
      const x = document.createElement("button"); x.textContent = "\u00d7"; x.title = "Close";
      Object.assign(x.style, { position: "absolute", top: "2px", right: "6px", border: "none", background: "none",
        fontSize: "18px", cursor: "pointer" });
      x.onclick = () => { fcNote.dismissed = true; showForecastNote(); };
      fcNote.el.appendChild(x);
    }
  }
  map.on("overlayadd overlayremove", showForecastNote);

  function loadAQHIGrid(url, targetLayer){
  
    fetch(url + "?v=" + Date.now())
  
      .then(r => r.json())
  
      .then(data => {
  
        console.log("Loaded AQHI grid:", url);

        if (targetLayer === window.layers.sk_forecast || targetLayer === window.layers.regina_forecast) {
          const why = forecastProblem(data);
          if (why) {
            console.warn("AQHI forecast not shown:", why);
            fcNote.text = why;
            showForecastNote();
            return;
          }
        }
  
        L.geoJSON(data, {
  
          style: aqhiGridStyle,
  
          onEachFeature: function(feature, layer){
  
            const p = feature.properties || {};
  
            const rawAQHI = Number(p.AQHI);
            
            let displayAQHI = "N/A";
            
            if (Number.isFinite(rawAQHI)) {
            
              const isForecast =
                targetLayer === window.layers.sk_forecast ||
                targetLayer === window.layers.regina_forecast;
            
              displayAQHI = isForecast
                ? rawAQHI.toFixed(1)
                : Math.round(rawAQHI);
            
              if (displayAQHI > 10) displayAQHI = "10+";
            }
            
            layer.bindTooltip(
              `
              AQHI: ${displayAQHI}<br>
              ${p.category ?? ""}
              `
            );
  
          }
  
        }).addTo(targetLayer);
  
      })
  
      .catch(err => {
        console.error("AQHI grid failed:", url, err);
      });

  }

  // =====================================================
  // AIRSHED ASSOCIATION STATIONS (WYAMZ / SESAA AirPointer units)
  // raw, unvalidated data - last 24h only, refreshed hourly
  // =====================================================

  function loadAirshedStations(url, targetLayer){

    fetch(url + "?v=" + Date.now())

      .then(r => r.json())

      .then(data => {

        console.log("Loaded airshed stations:", url);

        (data.features || []).forEach(feature => {

          const p = feature.properties || {};
          const [lon, lat] = feature.geometry.coordinates;

          // held = the station's page was down this hour, so this is its last
          // reading (kept up to 6 h by sk_airshed_pull.py) - draw it faded.
          const held = p.held === true;

          const marker = L.circleMarker([lat, lon], {
            radius: 13,
            fillColor: p.aqhi_color || "#999999",
            fillOpacity: held ? 0.45 : 0.9,
            color: held ? "#555" : "#fff",
            dashArray: held ? "3 3" : null,
            weight: 1.5,
            pane: window.dotPane("stationPane", 470)   // above the AQHI grid (see render.js)
          });

          const aqhiLine = (p.aqhi_display != null)
            ? `<b>AQHI: ${p.aqhi_display}</b> (${p.aqhi_category})<br>`
            : "";

          const rows = [
            ["PM2.5 (µg/m³)", p["PM2.5"]],
            ["O3 (ppb)", p.O3],
            ["NO2 (ppb)", p.NO2],
            ["H2S (ppb)", p.H2S],
            ["SO2 (ppb)", p.SO2],
            ["Site's own AQI (not AQHI)", p.AQI],
            ["Temp (°C)", p.TEMP],
            ["Wind", (p.WS != null ? p.WS + " m/s @ " + Math.round(p.WD) + "°" : null)]
          ].filter(([, v]) => v !== null && v !== undefined)
           .map(([label, v]) => `${label}: ${v}`)
           .join("<br>");

          marker.bindPopup(
            `<b>${p.station_name}</b> (${p.network})<br>` +
            aqhiLine +
            `${rows}<br>` +
            (held ? `<small><i>Last reading - the station's website is not updating right now.</i></small><br>` : "") +
            `<small>${p.reading_date} UTC · raw, unvalidated</small>`
          );

          marker.addTo(targetLayer);

          if (p.aqhi_display != null) {
            L.marker([lat, lon], {
              icon: L.divIcon({
                className: "aqhi-label-sm",
                html: p.aqhi_display,
                iconSize: [22, 22],
                iconAnchor: [11, 11]
              }),
              interactive: false
            }).addTo(targetLayer);
          }

        });

      })

      .catch(err => {
        console.error("Airshed stations failed:", url, err);
      });

  }


  
  
  const labels = {
  
    stations:"Stations",

    sk_current:"SK AQHI Current",
    sk_forecast:"SK AQHI 3hr Forecast",
    
    regina_current:"Regina AQHI Current",
    regina_forecast:"Regina AQHI 3hr Forecast",

    airshed:"Airshed Stations (WYAMZ/SESAA, raw)",

    purpleair:"PM sensors",
  
    firesmoke:"FireSmoke",
  
    weather_radar:"Radar",
    weather_wind_u:"Wind speed (ECCC)",
    wind_anim:"Animated winds + forecast",
    weather_lightning:"Lightning",
    weather_thunderstorm:(window.inWinterSeason && window.inWinterSeason()) ? "Winter Storm Outlook" : "Thunderstorm Outlook"
  
  };

  
  const overlays = {};
  (cfg.overlays || Object.keys(labels)).forEach(k => {
    if (k.startsWith("firesmoke") && !smokeSeason) return;   // off-season: no checkbox
    if(window.layers[k]) overlays[labels[k] || k] = window.layers[k];
  });
  window._layerControl = L.control.layers({OpenStreetMap:osm, Satellite:satellite}, overlays, {collapsed:false}).addTo(map);
  map.on("click", async e => { if(window.handleMapClick) await window.handleMapClick(e.latlng.lat, e.latlng.lng, map); });
};
