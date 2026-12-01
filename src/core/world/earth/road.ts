/**
 * The journey of a world of version 4 on its road (docs/V3/nodes/E1-earth-world.md): the emergent Earth's
 * director (core/earth/director.ts) lays the places; this lays them on the road as chapters, one chapter to a
 * place — home first, as the region the world was asked to begin in (the workshop's country, drawn as it always
 * was), then each place five kilometres of road (four stretches, the chapters' scale reckoned in) as a region of
 * its own (earth/region.ts, put in the registry the first time the journey reaches it: biomes.ts earthRegion).
 * Two places blend into each other over most of a chapter's length: they are neighbours on the Earth, and the
 * director made them alike enough to.
 *
 * Its pieces are shaped as version 3's journey's are (journey/road.ts JourneyRoad), so that whoever reads one —
 * the place names on the screen, the developer's journey strip — reads the other.
 */
import { earthRegion, type RegionDef } from '../biomes';
import { FLORA } from '../floraTables';
import { registerEarthProfile } from '../groundTables';
import { aliasRouteProfile, setRouteSettings, setSceneSnowLine } from '../routeProfiles';
import type { ChapterDealer, DealtChapter } from '../rules';
import { setSceneMonth } from '../sceneSeason';
import { setRegionWeather } from '../../env/weather';
import { weatherOfPlace } from './weather';
import { EarthJourney, type Scene } from '../../earth/director';
import { RoadDirector, type RoadType } from '../../earth/roads';
import { floraOfPlace } from './flora';
import { profileOfPlace } from './profile';
import { earthRegionId, regionOfPlace, settingsOf, templateOf, type EarthVersion } from './region';

/** a place's stretches (the chapters' scale reckoned in) */
export const PLACE_SLOTS = 4;
/** how much of the shorter of two chapters their blend may take: version 4's most of it; version 5's a third, each place's road its own for most of its length */
const BLEND_SHARE = 0.7;
const BLEND_SHARE_V5 = 0.35;

/** what the screen and the developer's tools read of a place (journey/road.ts SceneCard's name and tag) */
export interface EarthCard {
  name: string;
  tag: string;
  /** the director's place */
  place: Scene;
  /** its road (world version 5: core/earth/roads.ts) */
  road?: RoadType;
}

/** a piece of the journey on the road: home, or one of the director's places */
export interface EarthPiece {
  kind: 'home' | 'scene';
  scene: EarthCard | null;
  buffer: null;
  /** the director's index of the place (home: 0, the place the director begins at) */
  index: number;
  region: number;
  slots: number;
  start: number;
  end: number;
  border: number;
  threshold: null;
  thresholdLength: number;
}

export interface EarthChapter {
  region: number;
  length: number;
  border: number;
  first: number;
  end: number;
}

/**
 * The region of place k of a world: made the first time it is asked for (with the tables of the other modules
 * it needs a row in: its plants, its month, its ground profile, its kinds of country, its snow line), the same
 * index after.
 */
export function regionOfPlaceIn(seed: number, k: number, sc: Scene, road?: RoadType, firstSlot?: number, version: EarthVersion = road ? 5 : 4): number {
  const id = earthRegionId(seed, k, version);
  return earthRegion(id, (): RegionDef => {
    const def = regionOfPlace(sc, seed, k, road, version);
    const template = templateOf(sc);
    // (its plants its ecosystems' (earth/flora.ts), its ground plants too, belt by belt (earth/profile.ts))
    if (!FLORA[id]) FLORA[id] = floraOfPlace(sc, road);
    registerEarthProfile(profileOfPlace(sc, id));
    aliasRouteProfile(id, template);
    setSceneMonth(id, sc.macro.month);
    setRouteSettings(id, settingsOf(sc, road), road ? firstSlot : undefined);
    setSceneSnowLine(id, def.relief?.snow ?? 1e5);
    // (its weather its place's: its sky, its showers, its mist and fog, its dust, its storms)
    const weather = weatherOfPlace(sc);
    setRegionWeather(id, weather.calm, weather.kinds);
    return def;
  });
}

/** how far down the road a journey of version 7/8 is a gentle one (m): frozen at 12 km */
export const GENTLE_M = 12_000;
/** how far down the road a journey of version 9 is a gentle one (m): Milestone 3 20 km gentle start */
export const GENTLE_M_V9 = 20_000;

/** the journey of a world of version 4, 5, 7/8 or 9, on its road */
export class EarthRoad {
  readonly earth: EarthJourney;
  /** version 5's director of the roads (null: version 4's journey, its roads its regions' written by hand) */
  readonly roads: RoadDirector | null;
  readonly pieces: EarthPiece[] = [];
  readonly chapters: EarthChapter[] = [];

  constructor(
    readonly seed: number,
    readonly scale = 1,
    readonly slot = 1250,
    /** the region the world was asked to begin in: home (an index into BIOMES) */
    readonly home = 0,
    /** the widest blend the chapter plan allows (rules.ts transition at the world's scale) */
    readonly widest = 2000,
    /** the journey's version: 4, 5 (scenic roads), 7 (12 km gentle) or 9 (20 km gentle) */
    readonly version: EarthVersion = 4,
  ) {
    this.earth = new EarthJourney(
      seed | 0,
      version === 9 ? { drama: true, gentle: GENTLE_M_V9 } : version === 7 ? { drama: true, gentle: GENTLE_M } : version === 5 ? { drama: true } : {},
    );
    this.roads = version >= 5 ? new RoadDirector(this.earth, seed | 0) : null;
    this.push({ kind: 'home', scene: null, buffer: null, index: 0, region: home, slots: this.slotsOf(PLACE_SLOTS), border: 0, threshold: null, thresholdLength: 0 });
  }

  private slotsOf(n: number): number {
    return Math.max(1, Math.round(n * this.scale));
  }

  private push(p: Omit<EarthPiece, 'start' | 'end'>): void {
    const last = this.pieces[this.pieces.length - 1];
    const start = last ? last.end : 0;
    const piece: EarthPiece = { ...p, start, end: start + p.slots * this.slot };
    this.pieces.push(piece);
    this.chapters.push({ region: piece.region, length: piece.end - piece.start, border: piece.border, first: this.pieces.length - 1, end: this.pieces.length });
  }

  /** the next of the director's places laid on the road */
  private layOne(): void {
    const k = this.pieces.length;
    const sc = this.earth.sceneAt(k * 5000 + 1);
    const road = this.roads?.roadOf(k);
    const last = this.pieces[this.pieces.length - 1];
    const region = regionOfPlaceIn(this.seed, k, sc, road, Math.round(last.end / this.slot), this.version);
    const slots = this.slotsOf(PLACE_SLOTS);
    const border = Math.min(this.widest, (road ? BLEND_SHARE_V5 : BLEND_SHARE) * Math.min(slots * this.slot, last.end - last.start));
    // (version 5: the place's road named on the screen with it)
    const tag = road ? `${road.zh}·${sc.tag}` : sc.tag;
    this.push({ kind: 'scene', scene: { name: sc.name, tag, place: sc, ...(road ? { road } : {}) }, buffer: null, index: k, region, slots, border, threshold: null, thresholdLength: 0 });
  }

  /** chapter c of the road */
  chapter(c: number): EarthChapter {
    while (this.chapters.length <= c) this.layOne();
    return this.chapters[c];
  }

  /** the piece of the journey at a point of the road (m) */
  pieceAt(s: number): EarthPiece {
    const x = Math.max(0, s);
    while (this.pieces[this.pieces.length - 1].end <= x) this.layOne();
    let lo = 0;
    let hi = this.pieces.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.pieces[mid].end <= x) lo = mid + 1;
      else hi = mid;
    }
    return this.pieces[lo];
  }

  /** the director's place at a point of the road (home's too: the director's first) */
  placeAt(s: number): Scene {
    const p = this.pieceAt(s);
    return p.scene ? p.scene.place : this.earth.sceneAt(1);
  }

  /** the place the journey is in at a point of the road, as the screen names it; null at home */
  sceneAt(s: number): EarthCard | null {
    return this.pieceAt(s).scene;
  }
}

/** the journey of a world, made once and kept (the last few worlds asked) */
const roads = new Map<string, EarthRoad>();

export function earthRoad(seed: number, scale = 1, slot = 1250, home = 0, widest = 2000, version: EarthVersion = 4): EarthRoad {
  const key = `${seed | 0}|${scale}|${slot}|${home}|${widest}|${version}`;
  let r = roads.get(key);
  if (!r) {
    r = new EarthRoad(seed | 0, scale, slot, home, widest, version);
    roads.set(key, r);
    if (roads.size > 8) roads.delete(roads.keys().next().value!);
  }
  return r;
}

function dealt(c: EarthChapter): DealtChapter {
  return { region: c.region, length: c.length, border: c.border };
}

/**
 * The dealer of world version 5 (rules.ts ChapterDealer): the director's places on the road with their roads
 * (core/earth/roads.ts), from home.
 */
export const DEALER_V5: ChapterDealer = {
  first(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), 5).chapter(0));
  },
  next(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), 5).chapter(deal.regions.length));
  },
};

/**
 * The dealer of world version 7/8 (rules.ts ChapterDealer; docs/V3/plan/finish.md §二 6): version 5's, its journey begun
 * gently — the first twelve kilometres of the road through mild country, neither the snow's nor the desert's.
 */
export const DEALER_V7: ChapterDealer = {
  first(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), 7).chapter(0));
  },
  next(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), 7).chapter(deal.regions.length));
  },
};

/**
 * The dealer of world version 9 (Milestone 3): scenic Earth roads with a 20 km gentle start (GENTLE_M_V9).
 */
export const DEALER_V9: ChapterDealer = {
  first(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), 9).chapter(0));
  },
  next(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), 9).chapter(deal.regions.length));
  },
};

/**
 * The dealer of world version 4 (rules.ts ChapterDealer): the director's places on the road, from home — the
 * region the world was asked to begin in.
 */
export const DEALER_V4: ChapterDealer = {
  first(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale)).chapter(0));
  },
  next(deal) {
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale)).chapter(deal.regions.length));
  },
};
