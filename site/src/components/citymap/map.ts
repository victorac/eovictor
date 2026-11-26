// The map behind the About view: the world as a globe, and São Paulo's water,
// parks and streets when it zooms in. Drawn with d3 into the component's SVG
// (CityMap.astro, which also holds its styles); everything it needs to know
// comes from the component's data- attributes.
import * as d3 from "d3";
import * as topojson from "topojson-client";
import type {
  FeatureCollection,
  Geometry,
  GeoJsonProperties,
  Feature,
  Polygon,
} from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";

import world from "world-atlas/countries-110m.json";
import { gsap } from "gsap";
import rewind from "@mapbox/geojson-rewind";

export function mountCityMap(wrap: HTMLElement) {
  const center = JSON.parse(wrap.dataset.center!) as [number, number];
  const offset = JSON.parse(wrap.dataset.offset!) as [number, number];
  const utcOffset = Number(wrap.dataset.utc);
  const timeZone = wrap.dataset.tz!;

  const CITIES = [
    {
      name: wrap.dataset.city!,
      region: wrap.dataset.region!,
      center,
      focusOffset: offset,
      data: {
        water: "/data/sp-water-smooth.json",
        green: "/data/sp-green-smooth.json",
        streets: "/data/sp-streets.json",
        highlight: "/data/sp-highlight-smooth.json",
      },
    },
  ];

  let W = wrap.clientWidth,
    H = wrap.clientHeight;
  const fc = (features: any[]) =>
    ({ type: "FeatureCollection", features }) as any;

  const svg = d3.select<SVGSVGElement, unknown>("#map");
  const projection = d3.geoNaturalEarth1();
  const path = d3.geoPath(projection);
  const viewport = svg.append("g");

  const topo = world as unknown as Topology;
  const countries = (
    topojson.feature(
      topo,
      topo.objects.countries as GeometryCollection,
    ) as FeatureCollection<Geometry, GeoJsonProperties>
  ).features;
  const gCountry = viewport.append("g");
  const gTz = viewport.append("g");
  const gWater = viewport.append("g").style("opacity", 0);
  const gParks = viewport.append("g").style("opacity", 0);
  const gStreets = viewport.append("g").style("opacity", 0);
  const gHi = viewport.append("g").style("opacity", 0);

  const cityLabel = document.getElementById("city-label")!;
  const regionLabel = document.getElementById("region-label")!;

  const markers = CITIES.map((c) => {
    const m = document.createElement("div");
    m.className = "marker";
    // .mclock rides at the top-right of the city name in the globe view and
    // fades out with the marker as we zoom into the city.
    m.innerHTML = `<span class="dot"></span><span class="name">${c.name}<span class="mclock"></span></span>`;
    wrap.appendChild(m);
    return { city: c, el: m, clockEl: m.querySelector(".mclock") as HTMLElement };
  });
  let CITY_K = 1500;

  const K_START = 600,
    K_FULL = 1000;
  let state: "globe" | "city" = "globe";
  let activeCity = CITIES[0];
  let regionAnchor: [number, number] = [0, 0];
  let currentTransform = d3.zoomIdentity;
  const dataCache = new Map<string, any>();

  function tzBand(offsetHours: number): Feature<Polygon, GeoJsonProperties> {
    const c = offsetHours * 15,
      lo = c - 7.5,
      hi = c + 7.5,
      top = 84,
      bot = -84,
      step = 3;
    const ring: [number, number][] = [];
    for (let lat = bot; lat <= top; lat += step) ring.push([lo, lat]);
    for (let lat = top; lat >= bot; lat -= step) ring.push([hi, lat]);
    ring.push([lo, bot]);
    return rewind(
      {
        type: "Feature",
        properties: {},
        geometry: { type: "Polygon", coordinates: [ring] },
      },
      true,
    );
  }

  function drawWorld() {
    gCountry.selectAll("path").remove();
    gCountry
      .append("path")
      .attr("class", "country")
      .attr("d", path(fc(countries)) as any);
    gTz.selectAll("path").remove();
    gTz
      .append("path")
      .attr("class", "tz")
      .attr("d", path(tzBand(utcOffset)) as any);
  }

  let drawnCity = "";

  // Drop vertices closer together than about half a pixel at the deepest zoom:
  // the parks layer alone has 259k points, far more than a screen can show, and
  // every one of them was re-processed on every frame of a drag.
  const thin = (eps: number) => (sink: any) => {
    const eps2 = eps * eps;
    let lx = 0,
      ly = 0,
      first = true;
    return {
      point(x: number, y: number) {
        if (first || (x - lx) ** 2 + (y - ly) ** 2 >= eps2) {
          first = false;
          lx = x;
          ly = y;
          sink.point(x, y);
        }
      },
      lineStart() {
        first = true;
        sink.lineStart();
      },
      lineEnd() {
        sink.lineEnd();
      },
      polygonStart() {
        sink.polygonStart();
      },
      polygonEnd() {
        sink.polygonEnd();
      },
      sphere() {
        sink.sphere();
      },
    };
  };

  // A layer is split into many small paths so whatever is off screen can be
  // switched off (a single huge path is always rasterized in full). Streets are
  // long polylines, so they are first cut into short chunks; chunks and whole
  // polygons are then grouped by a fixed-size spatial cell (about a quarter of a screen
  // at the deepest zoom). Each tile remembers its bounds; `cull` hides the ones
  // out of view.
  type Tile = { el: SVGPathElement; x0: number; y0: number; x1: number; y1: number; shown: boolean };
  let tiles: Tile[] = [];
  const CHUNK = 12; // vertices per piece of a street

  function addTiled(
    g: d3.Selection<SVGGElement, unknown, HTMLElement, any>,
    cls: string,
    features: any[],
    lite: d3.GeoPath<any, any>,
  ) {
    const cell = (0.25 * W) / CITY_K;
    type Cell = { geoms: any[]; x0: number; y0: number; x1: number; y1: number };
    const cells = new Map<string, Cell>();
    const put = (geom: any, x0: number, y0: number, x1: number, y1: number) => {
      const key = `${Math.floor((x0 + x1) / 2 / cell)},${Math.floor((y0 + y1) / 2 / cell)}`;
      const c = cells.get(key) ?? { geoms: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      c.geoms.push(geom);
      c.x0 = Math.min(c.x0, x0); c.y0 = Math.min(c.y0, y0);
      c.x1 = Math.max(c.x1, x1); c.y1 = Math.max(c.y1, y1);
      cells.set(key, c);
    };
    for (const f of features) {
      const geom = f.geometry;
      if (!geom) continue;
      if (geom.type === "LineString" || geom.type === "MultiLineString") {
        const lines: number[][][] = geom.type === "LineString" ? [geom.coordinates] : geom.coordinates;
        for (const line of lines) {
          for (let i = 0; i < line.length - 1; i += CHUNK - 1) {
            const part = line.slice(i, i + CHUNK);
            if (part.length < 2) continue;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const pt of part) {
              const q = projection(pt as [number, number]);
              if (!q) continue;
              x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]);
              x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
            }
            if (Number.isFinite(x0 + y0 + x1 + y1)) put({ type: "LineString", coordinates: part }, x0, y0, x1, y1);
          }
        }
      } else {
        const [[x0, y0], [x1, y1]] = lite.bounds(f);
        if (Number.isFinite(x0 + y0 + x1 + y1)) put(geom, x0, y0, x1, y1);
      }
    }
    for (const c of cells.values()) {
      const el = g
        .append("path")
        .attr("class", cls)
        .attr("d", lite({ type: "GeometryCollection", geometries: c.geoms } as any) as any)
        .node()!;
      tiles.push({ el, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, shown: true });
    }
  }

  // show only the tiles that intersect the screen (plus a margin)
  function cull(t: d3.ZoomTransform) {
    if (!tiles.length) return;
    const m = 0.15;
    const x0 = (-W * m - t.x) / t.k;
    const x1 = (W * (1 + m) - t.x) / t.k;
    const y0 = (-H * m - t.y) / t.k;
    const y1 = (H * (1 + m) - t.y) / t.k;
    for (const tile of tiles) {
      const visible = tile.x1 >= x0 && tile.x0 <= x1 && tile.y1 >= y0 && tile.y0 <= y1;
      if (visible !== tile.shown) {
        tile.shown = visible;
        tile.el.style.display = visible ? "" : "none";
      }
    }
  }
  function drawCity(city: (typeof CITIES)[number]) {
    const data = dataCache.get(city.name);
    if (!data || drawnCity === city.name) return;
    drawnCity = city.name;
    [gWater, gParks, gStreets, gHi].forEach((g) =>
      g.selectAll("path").remove(),
    );
    tiles = [];
    const lite = d3.geoPath({
      stream: (sink: any) => projection.stream(thin(0.5 / CITY_K)(sink)),
    } as any);
    gWater
      .append("path")
      .attr("class", "water")
      .attr("d", lite(data.water) as any);
    addTiled(gParks, "park", data.green.features, lite);
    const isAve = (f: any) =>
      ["motorway", "trunk", "primary"].includes(f.properties?.highway);
    addTiled(gStreets, "street", data.streets.features.filter((f: any) => !isAve(f)), lite);
    addTiled(gStreets, "street avenue", data.streets.features.filter(isAve), lite);
    gHi
      .append("path")
      .attr("class", "highlight")
      .attr("d", path(data.hi) as any);
    activeCity.region = data.hi.features?.[0]?.properties?.name ?? city.region;
    regionLabel.textContent = activeCity.region;
    regionAnchor = path.centroid(data.hi);
  }

  async function loadDetail(c: (typeof CITIES)[number]) {
    if (dataCache.has(c.name)) return;
    const [water, green, streets, hi] = await Promise.all([
      d3.json<any>(c.data.water),
      d3.json<any>(c.data.green),
      d3.json<any>(c.data.streets),
      d3.json<any>(c.data.highlight),
    ]);
    dataCache.set(c.name, { water, green, hi, streets });
  }

  // labels are moved with transforms (no layout), centred on the point
  const place = (x: number, y: number) =>
    `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;

  // apply a transform: move the map + reposition/fade the overlays
  function applyTransform(transform: d3.ZoomTransform) {
    currentTransform = transform;
    viewport.attr("transform", transform.toString());
    viewport.style("--u", String(1 / transform.k)); // constant on-screen stroke widths
    cull(transform);
    const lod = Math.max(
      0,
      Math.min(1, (transform.k - K_START) / (K_FULL - K_START)),
    );
    gWater.style("opacity", lod);
    gParks.style("opacity", lod);
    gStreets.style("opacity", lod);
    gHi.style("opacity", lod);
    gCountry.style("opacity", 1 - 0.6 * lod);
    gTz.style("opacity", Math.max(0, 1 - lod * 1.6));

    const cp = transform.apply(projection(activeCity.center)!);
    cityLabel.style.transform = place(cp[0], cp[1] - 32);
    cityLabel.style.opacity = `${lod}`;
    const rp = transform.apply(regionAnchor);
    regionLabel.style.transform = place(rp[0], rp[1]);
    regionLabel.style.opacity = `${lod}`;

    for (const { city, el } of markers) {
      const mp = transform.apply(projection(city.center)!);
      el.style.transform = place(mp[0], mp[1]);
      el.style.opacity = `${Math.max(0, 1 - lod * 1.6)}`;
    }
    // the bottom-left clock belongs to the city view; in the globe view the
    // marker clock takes over, so crossfade this one in with the zoom.
    clock.style.opacity = `${0.9 * lod}`;
  }

  function transformFor(
    [lng, lat]: [number, number],
    k: number,
    offset: [number, number] = [0, 0],
  ) {
    const p = projection([lng, lat])!;
    return d3.zoomIdentity
      .translate(W / 2 - k * p[0] + offset[0], H / 2 - k * p[1] + offset[1])
      .scale(k);
  }
  let flight: gsap.core.Tween | null = null;
  function flyTo(target: d3.ZoomTransform, dur = 2.4) {
    flight?.kill();
    const o = {
      k: currentTransform.k,
      x: currentTransform.x,
      y: currentTransform.y,
    };
    flight = gsap.to(o, {
      k: target.k,
      x: target.x,
      y: target.y,
      duration: dur,
      ease: "power2.inOut",
      onUpdate: () =>
        applyTransform(d3.zoomIdentity.translate(o.x, o.y).scale(o.k)),
    });
  }

  // The desktop focusOffset (px) nudges the city aside to clear the content
  // column. On mobile there's no side column and the offset is a big fraction
  // of the width, so center the city instead.
  function cityOffset(): [number, number] {
    if (W >= 480) return activeCity.focusOffset;
    // phones: centre the city in the free band between the toolbar and the top
    // of the card, so it never covers the label
    const stack = document.querySelector(".about__stack");
    const top = stack ? stack.getBoundingClientRect().top : H * 0.6;
    return [84, (72 + top) / 2 - H / 2];
  }

  async function goCity(c: (typeof CITIES)[number]) {
    activeCity = c;
    cityLabel.textContent = c.name;
    await loadDetail(c);
    drawCity(c);
    state = "city";
    wrap.classList.add("in-city");
    flyTo(transformFor(c.center, CITY_K, cityOffset()));
  }
  function goGlobe() {
    state = "globe";
    drag = null;
    clearTimeout(returnTimer);
    setExploring(false);
    wrap.classList.remove("in-city");
    flyTo(globeTransform());
  }
  function toggle() {
    state === "globe" ? goCity(activeCity) : goGlobe();
  }

  // double-click / double-tap on the map, or a window event from elsewhere on the page
  svg.node()!.addEventListener("dblclick", (e) => {
    e.preventDefault();
    toggle();
  });
  window.addEventListener("citymap:toggle", toggle);

  // Phones: drag anywhere (the card included) to look around the zoomed-in city.
  // The card hides while dragging (html[data-exploring]); a pause
  // after letting go, the card returns and the map glides back to the city.
  const phone = window.matchMedia("(max-width: 600px)");
  const RETURN_DELAY_MS = 2000; // how long the map stays where it was left
  let returnTimer = 0;
  let drag: {
    id: number;
    x: number;
    y: number;
    from: d3.ZoomTransform;
    moved: boolean;
  } | null = null;
  let pending: d3.ZoomTransform | null = null;
  let panFrame = 0;
  const flushPan = () => {
    panFrame = 0;
    if (pending) applyTransform(pending);
    pending = null;
  };
  const setExploring = (on: boolean) =>
    document.documentElement.toggleAttribute("data-exploring", on);
  const homeTransform = () =>
    transformFor(activeCity.center, CITY_K, cityOffset());
  const clamp = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, v));
  const canExplore = () =>
    phone.matches &&
    state === "city" &&
    document.documentElement.dataset.view === "about";

  svg.node()!.style.touchAction = "none";
  document.addEventListener("pointerdown", (e) => {
    if (!canExplore() || !e.isPrimary) return;
    // taps on links and the toolbar stay taps
    if ((e.target as Element).closest("a, button, .toolbar")) return;
    clearTimeout(returnTimer);
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      from: currentTransform,
      moved: false,
    };
  });
  document.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 6) return; // still a tap
      drag.moved = true;
      flight?.kill();
      getSelection()?.removeAllRanges(); // a drag is not a text selection
      try {
        (e.target as Element).setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone: keep dragging without capture */
      }
      setExploring(true);
    }
    const home = homeTransform();
    const x = clamp(drag.from.x + dx, home.x - W * 1.2, home.x + W * 1.2);
    const y = clamp(drag.from.y + dy, home.y - H, home.y + H);
    // pointer events can arrive faster than frames: keep only the latest
    pending = d3.zoomIdentity.translate(x, y).scale(drag.from.k);
    if (!panFrame) panFrame = requestAnimationFrame(flushPan);
  });
  const endDrag = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    cancelAnimationFrame(panFrame);
    flushPan();
    if (!moved) return;
    returnTimer = window.setTimeout(() => {
      setExploring(false);
      if (state === "city") flyTo(homeTransform(), 1.4);
    }, RETURN_DELAY_MS);
  };
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);
  // The city detail is ~16 MB of GeoJSON. Fetch and draw it while the browser is
  // idle so entering the projects state never waits on the network or on
  // building the SVG paths.
  const warmCity = async () => {
    await loadDetail(activeCity);
    drawCity(activeCity);
    applyTransform(currentTransform); // keep the (hidden) detail layers at lod opacity
  };
  if ("requestIdleCallback" in window) {
    requestIdleCallback(() => warmCity(), { timeout: 3000 });
  } else {
    setTimeout(warmCity, 1500);
  }
  // idempotent variant for the page's scroll state machine
  window.addEventListener("citymap:set", (e) => {
    const want = (e as CustomEvent<"globe" | "city">).detail;
    if (want === "city" && state === "globe") goCity(activeCity);
    if (want === "globe" && state === "city") goGlobe();
  });

  function globeTransform(): d3.ZoomTransform {
    if (H <= W && W > 1000) return d3.zoomIdentity;
    const [[, y0], [, y1]] = d3.geoPath(projection).bounds({ type: "Sphere" });
    const k = H / (y1 - y0);
    const [lng, lat] = activeCity.center;
    return transformFor([lng, lat + 18], k);
  }

  function setSize() {
    W = wrap.clientWidth;
    H = wrap.clientHeight;
    svg.attr("viewBox", `0 0 ${W} ${H}`);
    projection.fitSize([W, H], { type: "Sphere" });
    // Zoom depends on viewport width; compute it here so the city view is
    // framed correctly on first load too — not only after a resize event.
    CITY_K = W < 480 ? 4200 : 1500;
  }
  function resize() {
    // Mobile browsers fire `resize` when the address bar shows/hides. With the
    // background pinned to the large-viewport height, the map box doesn't
    // actually change, so bail out to avoid a needless re-fit and any jitter.
    if (wrap.clientWidth === W && wrap.clientHeight === H) return;
    setSize();
    drawWorld();
    if (dataCache.has(activeCity.name)) drawCity(activeCity);
    applyTransform(
      state === "city"
        ? transformFor(activeCity.center, CITY_K, cityOffset())
        : globeTransform(),
    );
  }

  // clock
  const clock = document.getElementById("clock")!;
  document.body.appendChild(clock); // lift out of the map's stacking context
  const clockFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const utcLabel = `UTC${utcOffset >= 0 ? "+" : ""}${utcOffset}`;
  const tick = () => {
    const text = `${clockFmt.format(new Date())} · ${utcLabel}`;
    clock.textContent = text;
    for (const { clockEl } of markers) clockEl.textContent = text;
  };
  tick();
  setInterval(tick, 1000);

  // init
  setSize();
  drawWorld();
  applyTransform(globeTransform());
  let rt: number;
  window.addEventListener("resize", () => {
    clearTimeout(rt);
    rt = window.setTimeout(resize, 150);
  });
}
