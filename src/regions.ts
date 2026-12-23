export interface Region {
  id: string;
  name: string;
  blurb: string;
  status: 'ready' | 'soon';
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  tiles?: string;
}

export const REGIONS: Region[] = [
  {
    id: 'dar',
    name: 'Dar es Salaam',
    blurb: 'Dar es Salaam Region · buildings, roads & terrain',
    status: 'ready',
    center: [39.268, -6.812],
    zoom: 13.1,
    pitch: 60,
    bearing: -24,
    tiles: 'tiles/dar.pmtiles',
  },
  {
    id: 'pwani',
    name: 'Pwani',
    blurb: 'Pwani Region · coastal mainland',
    status: 'ready',
    center: [38.9, -6.9],
    zoom: 10.5,
    pitch: 55,
    bearing: 0,
    tiles: 'tiles/pwani.pmtiles',
  },
  {
    id: 'zanzibar',
    name: 'Zanzibar',
    blurb: 'Unguja & Pemba · spice islands',
    status: 'ready',
    center: [39.3, -6.1],
    zoom: 11,
    pitch: 55,
    bearing: 0,
    tiles: 'tiles/zanzibar.pmtiles',
  },
  {
    id: 'morogoro',
    name: 'Morogoro',
    blurb: 'Morogoro Region · highlands & plains',
    status: 'ready',
    center: [37.66, -6.82],
    zoom: 9.5,
    pitch: 55,
    bearing: 0,
    tiles: 'tiles/morogoro.pmtiles',
  },
  {
    id: 'dodoma',
    name: 'Dodoma',
    blurb: 'Dodoma Region · capital of Tanzania',
    status: 'ready',
    center: [35.74, -6.17],
    zoom: 10,
    pitch: 55,
    bearing: 0,
    tiles: 'tiles/dodoma.pmtiles',
  },
  {
    id: 'arusha',
    name: 'Arusha & Kilimanjaro',
    blurb: 'Northern circuit · mountains',
    status: 'ready',
    center: [36.7, -3.3],
    zoom: 9,
    pitch: 60,
    bearing: 0,
    tiles: 'tiles/arusha.pmtiles',
  },
];

export interface Viewpoint {
  name: string;
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

export const VIEWPOINTS: Viewpoint[] = [
  { name: 'City Centre', center: [39.283, -6.814], zoom: 15.2, pitch: 64, bearing: -32 },
  { name: 'Kariakoo', center: [39.27, -6.818], zoom: 16.1, pitch: 66, bearing: 12 },
  { name: 'Msasani Peninsula', center: [39.278, -6.752], zoom: 14.9, pitch: 60, bearing: -70 },
  { name: 'Kigamboni', center: [39.312, -6.832], zoom: 14.4, pitch: 62, bearing: -10 },
  { name: 'Airport', center: [39.203, -6.878], zoom: 14.2, pitch: 58, bearing: 20 },
];
