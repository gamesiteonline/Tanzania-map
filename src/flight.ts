import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';

export interface TourStop {
  name: string;
  note: string;
  lng: number;
  lat: number;
  /** Cruise altitude in metres. */
  alt: number;
  /** Cruise speed in m/s. */
  speed: number;
  /** Distance in metres at which the autopilot advances to the next stop. */
  radius: number;
}

/**
 * Grand loop around Tanzania, starting and ending in Dar es Salaam.
 * Stop 0 is the departure point; legs 1..17 are the tour destinations.
 */
export const TOUR_STOPS: TourStop[] = [
  { name: 'Dar es Salaam', note: 'departure', lng: 39.28, lat: -6.815, alt: 2200, speed: 180, radius: 9000 },
  { name: 'Bagamoyo & Pwani coast', note: 'historic Swahili coast', lng: 38.90, lat: -6.44, alt: 2400, speed: 190, radius: 7000 },
  { name: 'Zanzibar', note: 'Unguja · spice island', lng: 39.30, lat: -6.16, alt: 2600, speed: 190, radius: 8000 },
  { name: 'Tanga', note: 'northern coast', lng: 39.10, lat: -5.07, alt: 2800, speed: 200, radius: 8000 },
  { name: 'Kilimanjaro', note: 'the roof of Africa', lng: 37.35, lat: -3.07, alt: 7200, speed: 200, radius: 12000 },
  { name: 'Arusha', note: 'northern circuit', lng: 36.68, lat: -3.37, alt: 4500, speed: 190, radius: 8000 },
  { name: 'Lake Manyara', note: 'rift valley escarpment', lng: 35.75, lat: -3.60, alt: 4500, speed: 190, radius: 9000 },
  { name: 'Mwanza & Lake Victoria', note: 'the great lake', lng: 32.90, lat: -2.52, alt: 4500, speed: 200, radius: 10000 },
  { name: 'Kigoma & Lake Tanganyika', note: 'western shore', lng: 29.66, lat: -4.88, alt: 5000, speed: 200, radius: 10000 },
  { name: 'Tabora', note: 'central plateau', lng: 32.80, lat: -5.02, alt: 4500, speed: 200, radius: 8000 },
  { name: 'Dodoma', note: 'capital of Tanzania', lng: 35.74, lat: -6.17, alt: 4500, speed: 200, radius: 8000 },
  { name: 'Morogoro', note: 'Uluguru highlands', lng: 37.66, lat: -6.82, alt: 4500, speed: 190, radius: 8000 },
  { name: 'Iringa', note: 'southern highlands', lng: 35.69, lat: -7.77, alt: 4800, speed: 190, radius: 8000 },
  { name: 'Mbeya', note: 'southern highlands', lng: 33.46, lat: -8.90, alt: 5200, speed: 200, radius: 8000 },
  { name: 'Songea', note: 'Ruvuma interior', lng: 35.65, lat: -10.68, alt: 4500, speed: 200, radius: 8000 },
  { name: 'Mtwara', note: 'southern coast', lng: 40.18, lat: -10.27, alt: 4000, speed: 200, radius: 8000 },
  { name: 'Lindi', note: 'southern coast', lng: 39.71, lat: -9.99, alt: 3500, speed: 190, radius: 7000 },
  { name: 'Dar es Salaam', note: 'home, via the coast', lng: 39.28, lat: -6.815, alt: 2200, speed: 180, radius: 9000 },
];

const R_EARTH = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function wrap360(v: number): number {
  return ((v % 360) + 360) % 360;
}

function wrap180(v: number): number {
  return ((v + 180) % 360 + 360) % 360 - 180;
}

function approach(current: number, target: number, maxStep: number): number {
  if (Math.abs(target - current) <= maxStep) return target;
  return current + Math.sign(target - current) * maxStep;
}

function distanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = rad(lat1);
  const p2 = rad(lat2);
  const dp = rad(lat2 - lat1);
  const dl = rad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = rad(lat1);
  const p2 = rad(lat2);
  const dl = rad(lon2 - lon1);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return wrap360(deg(Math.atan2(y, x)));
}

/** Approximate camera altitude (metres) → MapLibre zoom for a forward-looking plane view. */
function zoomForAltitude(alt: number, latitude: number): number {
  const mpp0 = 156543.03392 * Math.cos(rad(latitude));
  return clamp(Math.log2((mpp0 * 90) / Math.max(alt, 40)), 3.5, 17.5);
}

/** Zoom at which the extruded 3D plane replaces the flat DOM sprite. */
const PLANE3D_ZOOM = 12.25;

interface PlanePart {
  /** Outline in Cessna-sized metres, +x = right wing, +y = nose. */
  pts: Array<[number, number]>;
  /** Extrusion thickness in metres (before altitude scaling). */
  lo: number;
  hi: number;
  color: string;
}

/**
 * Little tourist-plane parts (roughly a Cessna 172 seen from above).
 * Extruded thickness values are relative to the flight altitude `alt`.
 */
function planeParts(propPhase: number): PlanePart[] {
  const blade = 0.5 + 0.5 * Math.abs(Math.sin(propPhase));
  const body = '#fbf6ea';
  const accent = '#d9534f';
  const glass = '#22435c';
  const dark = '#262a2e';
  return [
    {
      // fuselage, nose at +4.15 m, tail at -3.95 m
      pts: [
        [0, 4.15], [0.34, 3.75], [0.55, 2.3], [0.55, -2.3],
        [0.36, -3.7], [0, -3.95], [-0.36, -3.7], [-0.55, -2.3],
        [-0.55, 2.3], [-0.34, 3.75],
      ],
      lo: -0.6,
      hi: 0.6,
      color: body,
    },
    {
      // main wing, one slab across both sides (low wing)
      pts: [[-5.5, 1.0], [-5.5, 0.1], [5.5, 0.1], [5.5, 1.0]],
      lo: -0.78,
      hi: -0.45,
      color: body,
    },
    { pts: [[-5.5, 1.0], [-5.5, 0.1], [-4.6, 0.1], [-4.6, 1.0]], lo: -0.79, hi: -0.44, color: accent },
    { pts: [[4.6, 1.0], [4.6, 0.1], [5.5, 0.1], [5.5, 1.0]], lo: -0.79, hi: -0.44, color: accent },
    {
      // horizontal stabiliser
      pts: [[-1.7, -3.0], [-1.7, -3.7], [1.7, -3.7], [1.7, -3.0]],
      lo: -0.3,
      hi: -0.05,
      color: body,
    },
    {
      // vertical fin, extruded above the tail
      pts: [[-0.07, -3.95], [-0.07, -2.9], [0.07, -2.9], [0.07, -3.95]],
      lo: 0.4,
      hi: 1.55,
      color: accent,
    },
    {
      // cabin canopy
      pts: [[-0.3, 2.45], [-0.3, 1.55], [0.3, 1.55], [0.3, 2.45]],
      lo: 0.45,
      hi: 0.95,
      color: glass,
    },
    {
      // spinning propeller blade at the nose
      pts: [[-0.06, 4.0 + blade], [-0.06, 4.0 - blade], [0.06, 4.0 - blade], [0.06, 4.0 + blade]],
      lo: -0.35,
      hi: 0.35,
      color: dark,
    },
  ];
}

/** Build the extruded plane FeatureCollection at a world position and heading. */
function planeFeatures(
  lng: number,
  lat: number,
  headingDeg: number,
  alt: number,
  aheadM: number,
  scale: number,
  propPhase: number,
) {
  const hRad = rad(headingDeg);
  const cosH = Math.cos(hRad);
  const sinH = Math.sin(hRad);
  const mLat = 1 / 111320;
  const mLng = 1 / (111320 * Math.max(0.1, Math.cos(rad(lat))));

  const features = planeParts(propPhase).map((part) => {
    const ring: Array<[number, number]> = part.pts.map(([x, y]) => {
      // local metres → world metres, shifted 'ahead' along the flight path
      const east = aheadM + (x * cosH + y * sinH) * scale;
      const north = (-x * sinH + y * cosH) * scale;
      return [lng + east * mLng, lat + north * mLat];
    });
    ring.push(ring[0]);
    return {
      type: 'Feature' as const,
      geometry: { type: 'Polygon' as const, coordinates: [ring] },
      properties: {
        b: Math.max(0, alt + part.lo * scale),
        h: Math.max(1, alt + part.hi * scale),
        c: part.color,
      },
    };
  });
  return { type: 'FeatureCollection' as const, features };
}

const MANUAL_KEYS = new Set([
  'KeyW', 'KeyS', 'KeyA', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'KeyZ',
]);

function isTypingTarget(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
}

export interface FlightOptions {
  subtitleEl: HTMLElement;
  onEnter?: () => void;
}

export interface FlightController {
  toggle: () => void;
  enter: () => void;
  exit: () => void;
  skip: () => void;
  teleport: (lng: number, lat: number, alt: number, leg?: number) => void;
  isActive: () => boolean;
  getState: () => {
    active: boolean;
    autopilot: boolean;
    legIndex: number;
    nextStop: string;
    lng: number;
    lat: number;
    alt: number;
    heading: number;
    speed: number;
    bank: number;
    zoom: number;
  };
}

export function createFlightController(map: MlMap, opts: FlightOptions): FlightController {
  const toggleBtn = document.getElementById('plane-toggle') as HTMLButtonElement;
  const toggleLabel = document.getElementById('plane-toggle-label')!;
  const sprite = document.getElementById('plane-sprite')!;
  const badge = document.getElementById('flight-mode-badge')!;
  const stopEl = document.getElementById('flight-stop')!;
  const nextEl = document.getElementById('flight-next')!;
  const altEl = document.getElementById('flight-alt')!;
  const spdEl = document.getElementById('flight-spd')!;
  const hdgEl = document.getElementById('flight-hdg')!;
  const progressEl = document.getElementById('flight-progress')!;
  const autoBtn = document.getElementById('flight-auto') as HTMLButtonElement;
  const nextBtn = document.getElementById('flight-next-btn') as HTMLButtonElement;
  const exitBtn = document.getElementById('flight-exit') as HTMLButtonElement;

  const TOTAL_LEGS = TOUR_STOPS.length - 1;

  let active = false;
  let autopilot = true;
  let legIndex = 1;

  // Flight state
  let lng = 39.28;
  let lat = -6.815;
  let alt = 1500;
  let heading = 340;
  let speed = 180;
  let bank = 0; // degrees, + = right bank
  let pitch = 0; // degrees, + = nose up
  let throttle = 0.4;
  let zoom = 13;

  const keys = new Set<string>();
  let propPhase = 0;
  let savedView: { center: [number, number]; zoom: number; pitch: number; bearing: number } | null = null;
  let subtitleBefore = '';
  let lastTs = 0;
  let hudAccum = 0;

  const mapHandlers = [
    map.dragPan,
    map.dragRotate,
    map.scrollZoom,
    map.boxZoom,
    map.doubleClickZoom,
    map.keyboard,
    map.touchZoomRotate,
  ].filter(Boolean);

  function advanceLeg() {
    legIndex += 1;
    if (legIndex > TOTAL_LEGS) legIndex = 1;
  }

  function resetFlight() {
    const start = TOUR_STOPS[0];
    const first = TOUR_STOPS[1];
    lng = start.lng;
    lat = start.lat;
    alt = 1500;
    heading = bearingDeg(start.lat, start.lng, first.lat, first.lng);
    speed = 180;
    bank = 0;
    pitch = 0;
    throttle = clamp((speed - 110) / 190, 0, 1.6);
    legIndex = 1;
    autopilot = true;
    zoom = zoomForAltitude(alt, lat);
    keys.clear();
  }

  function takeManual() {
    if (!active || !autopilot) return;
    autopilot = false;
    throttle = clamp((speed - 110) / 190, 0, 1.6);
    pitch = 0;
    bank = 0;
    updateHud();
  }

  function setAutopilot(on: boolean) {
    if (!active) return;
    if (autopilot === on) return;
    autopilot = on;
    if (!on) {
      throttle = clamp((speed - 110) / 190, 0, 1.6);
      pitch = 0;
      bank = 0;
      keys.clear();
    }
    updateHud();
  }

  function updateHud() {
    const target = TOUR_STOPS[legIndex];
    badge.textContent = autopilot ? 'AUTOPILOT' : 'MANUAL';
    badge.classList.toggle('manual', !autopilot);
    stopEl.textContent = `Country tour · leg ${legIndex} / ${TOTAL_LEGS}`;
    nextEl.textContent = `${target.name} — ${target.note}`;
    altEl.textContent = `${Math.round(alt).toLocaleString('en-US')} m`;
    spdEl.textContent = `${Math.round(speed * 3.6).toLocaleString('en-US')} km/h`;
    hdgEl.textContent = `${String(Math.round(wrap360(heading)) % 360).padStart(3, '0')}°`;
    progressEl.textContent = `${legIndex} / ${TOTAL_LEGS}`;
    autoBtn.textContent = autopilot ? 'Autopilot: on' : 'Resume tour';
    autoBtn.classList.toggle('is-on', autopilot);
    opts.subtitleEl.textContent = autopilot
      ? 'Plane mode · autopilot country tour'
      : 'Plane mode · manual flight — W/S climb & dive, A/D turn';
  }

  function enter() {
    if (active) return;
    savedView = {
      center: [map.getCenter().lng, map.getCenter().lat],
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };
    subtitleBefore = opts.subtitleEl.textContent ?? '';
    map.stop();
    for (const h of mapHandlers) h.disable();
    opts.onEnter?.();
    resetFlight();
    active = true;
    lastTs = 0;
    document.body.classList.add('plane-mode');
    toggleBtn.classList.add('is-active');
    toggleLabel.textContent = 'Exit plane';
    sprite.style.setProperty('--roll', '0deg');
    updateHud();
  }

  function exit() {
    if (!active) return;
    active = false;
    keys.clear();
    document.body.classList.remove('plane-mode');
    toggleBtn.classList.remove('is-active');
    toggleLabel.textContent = 'Plane mode';
    opts.subtitleEl.textContent = subtitleBefore;
    sprite.style.opacity = '';
    const src = map.getSource('plane') as GeoJSONSource | undefined;
    src?.setData({ type: 'FeatureCollection', features: [] });
    for (const h of mapHandlers) h.enable();
    map.getCanvas().style.cursor = '';
    if (savedView) {
      map.flyTo({
        center: savedView.center,
        zoom: savedView.zoom,
        pitch: savedView.pitch,
        bearing: savedView.bearing,
        speed: 0.9,
        curve: 1.35,
        essential: true,
      });
    }
  }

  function toggle() {
    if (active) exit();
    else enter();
  }

  function moveGround(distM: number) {
    const ang = rad(heading);
    const latRad = rad(lat);
    lat = clamp(lat + deg((Math.cos(ang) * distM) / R_EARTH), -85, 85);
    lng = lng + deg((Math.sin(ang) * distM) / (R_EARTH * Math.cos(latRad)));
    if (lng > 180) lng -= 360;
    if (lng < -180) lng += 360;
  }

  function update(dt: number) {
    if (autopilot) {
      let target = TOUR_STOPS[legIndex];
      let dist = distanceM(lat, lng, target.lat, target.lng);
      if (dist < target.radius) {
        advanceLeg();
        target = TOUR_STOPS[legIndex];
        dist = distanceM(lat, lng, target.lat, target.lng);
      }

      const desiredHeading = bearingDeg(lat, lng, target.lat, target.lng);
      const err = wrap180(desiredHeading - heading);
      const desiredBank = clamp(err * 1.35, -38, 38);
      bank = approach(bank, desiredBank, 85 * dt);
      heading = wrap360(heading + (bank / 38) * 16 * dt);

      const altDiff = target.alt - alt;
      alt += altDiff * Math.min(1, dt * 0.5);
      pitch = approach(pitch, clamp(altDiff * 0.0025, -12, 12), 28 * dt);
      speed = approach(speed, target.speed, 45 * dt);

      // Scenic near a stop, time-compressed cruise between distant stops.
      let timeScale = 1;
      if (dist > 3200) timeScale = clamp((dist / 8000) * 2.5, 1, 60);
      const absErr = Math.abs(err);
      if (absErr > 90) timeScale = Math.min(timeScale, 5);
      else if (absErr > 45) timeScale = Math.min(timeScale, 12);
      moveGround(speed * dt * timeScale);

      if (distanceM(lat, lng, target.lat, target.lng) < target.radius) {
        advanceLeg();
      }
    } else {
      const up = keys.has('KeyW') || keys.has('ArrowUp');
      const down = keys.has('KeyS') || keys.has('ArrowDown');
      const left = keys.has('KeyA') || keys.has('ArrowLeft');
      const right = keys.has('KeyD') || keys.has('ArrowRight');
      const faster = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const slower = keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyZ');

      const desiredBank = ((right ? 1 : 0) - (left ? 1 : 0)) * 40;
      bank = approach(bank, desiredBank, 115 * dt);
      heading = wrap360(heading + (bank / 40) * 10 * dt);

      const desiredPitch = ((up ? 1 : 0) - (down ? 1 : 0)) * 20;
      pitch = approach(pitch, desiredPitch, 65 * dt);

      if (faster) throttle = clamp(throttle + 0.9 * dt, 0, 1.6);
      if (slower) throttle = clamp(throttle - 0.9 * dt, 0, 1.6);
      const targetSpeed = 110 + throttle * 190;
      speed = approach(speed, targetSpeed, 75 * dt);

      const climb = clamp(Math.sin(rad(pitch)) * speed, -30, 30);
      alt = clamp(alt + climb * dt, 70, 16000);
      moveGround(speed * dt);
    }
  }

  function applyCamera(dt: number) {
    const target = TOUR_STOPS[legIndex];
    const dist = distanceM(lat, lng, target.lat, target.lng);
    const baseZoom = zoomForAltitude(alt, lat);
    let desiredZoom = baseZoom;
    if (autopilot) {
      // Pull back to a country-scale view on long cruise legs.
      const far = clamp(dist / 140000, 0, 1);
      const cruiseZoom = 10.6 - far * 1.0;
      desiredZoom = Math.min(baseZoom, cruiseZoom + (1 - far) * 2.3);
    }
    zoom += (desiredZoom - zoom) * Math.min(1, dt * (autopilot ? 1.6 : 3));
    const camPitch = 72 + clamp(pitch * 0.35, -6, 8);
    map.jumpTo({
      center: [lng, lat],
      zoom,
      bearing: heading,
      pitch: camPitch,
    });
    sprite.style.setProperty('--roll', `${bank.toFixed(1)}deg`);

    // Extruded 3D tourist plane when close enough; DOM sprite when zoomed out.
    const src = map.getSource('plane') as GeoJSONSource | undefined;
    if (src) {
      if (zoom >= PLANE3D_ZOOM) {
        sprite.style.opacity = '0';
        const scale = clamp(alt / 150, 1.2, 90);
        const ahead = clamp(alt * Math.tan(rad(camPitch)) * 0.36, 40, 12000);
        propPhase += dt * 60;
        src.setData(planeFeatures(lng, lat, heading, alt, ahead, scale, propPhase) as never);
      } else {
        sprite.style.opacity = '1';
      }
    }
  }

  function frame(ts: number) {
    window.requestAnimationFrame(frame);
    if (!active) {
      lastTs = 0;
      return;
    }
    if (!lastTs) {
      lastTs = ts;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    update(dt);
    applyCamera(dt);
    hudAccum += dt;
    if (hudAccum >= 0.1) {
      hudAccum = 0;
      updateHud();
    }
  }

  toggleBtn.addEventListener('click', toggle);
  exitBtn.addEventListener('click', exit);
  nextBtn.addEventListener('click', () => {
    advanceLeg();
    updateHud();
  });
  autoBtn.addEventListener('click', () => setAutopilot(!autopilot));

  window.addEventListener('keydown', (e) => {
    if (isTypingTarget(e)) return;
    if (e.code === 'KeyP') {
      if (!e.repeat) toggle();
      e.preventDefault();
      return;
    }
    if (!active) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      exit();
      return;
    }
    if (!MANUAL_KEYS.has(e.code)) return;
    e.preventDefault();
    keys.add(e.code);
    if (autopilot) takeManual();
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
  });

  window.requestAnimationFrame(frame);

  return {
    toggle,
    enter,
    exit,
    skip: () => {
      advanceLeg();
      updateHud();
    },
    teleport: (nextLng, nextLat, nextAlt, leg) => {
      lng = nextLng;
      lat = nextLat;
      alt = clamp(nextAlt, 70, 16000);
      if (leg != null) legIndex = clamp(Math.round(leg), 1, TOTAL_LEGS);
      zoom = zoomForAltitude(alt, lat);
      if (active) updateHud();
    },
    isActive: () => active,
    getState: () => ({
      active,
      autopilot,
      legIndex,
      nextStop: TOUR_STOPS[legIndex].name,
      lng,
      lat,
      alt,
      heading,
      speed,
      bank,
      zoom,
    }),
  };
}
