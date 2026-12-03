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
/** how much of the shorter of two chapters their blend may take: version 4's most of it; version 5's a third; version 10's a quarter (matches rules.ts V10_TRANSITION_SHARE) */
const BLEND_SHARE = 0.7;
const BLEND_SHARE_V5 = 0.35;
/** World v10 chapter length and transition share (kept in sync with rules.ts V10_CHAPTER_M / V10_TRANSITION_SHARE without a circular runtime import) */
const CHAPTER_M_V10 = 1700;
const BLEND_SHARE_V10 = 0.25;
/** (world version 11) the length over which the country changes at a gate between two belts (m): within its ridge */
export const GATE_BLEND_M = 150;
/** … and at a soft gate, between two green countries: a neighbours' blend, a bridge in the midst of it */
export const GATE_SOFT_M = 520;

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
    setRouteSettings(id, settingsOf(sc, road, version), road ? firstSlot : undefined);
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

/** the journey of a world of version 4, 5, 7/8, 9 or 10, on its road */
export class EarthRoad {
  readonly earth: EarthJourney;
  /** version 5+'s director of the roads (null: version 4's journey, its roads its regions' written by hand) */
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
    /** the journey's version: 4, 5 (scenic roads), 7 (12 km gentle), 9 (20 km gentle), 10 (1.7 km full-random tour) or 11 (belts) */
    readonly version: EarthVersion = 4,
  ) {
    this.earth = new EarthJourney(
      seed | 0,
      version === 11
        ? { drama: true, compact: true, belts: true }
        : version === 10
        ? { drama: true, compact: true }
        : version === 9
          ? { drama: true, gentle: GENTLE_M_V9 }
          : version === 7
            ? { drama: true, gentle: GENTLE_M }
            : version === 5
              ? { drama: true }
              : {},
    );
    this.roads = version >= 5 ? new RoadDirector(this.earth, seed | 0) : null;
    if (version === 11) {
      if (home !== 0) {
        // (an address that names the country to begin in, ?biome=…: that region written by hand, a lesser place long)
        this.push({ kind: 'home', scene: null, buffer: null, index: 0, region: home, slots: this.slotsOf(PLACE_SLOTS / 2), border: 0, threshold: null, thresholdLength: 0 });
      } else {
        // (the journey's first place: its first belt's mild doorstep — core/earth/belts.ts)
        const sc0 = this.earth.sceneAt(1);
        const road0 = this.roads?.roadOf(0);
        const region0 = regionOfPlaceIn(this.seed, 0, sc0, road0, 0, 11);
        const tag0 = road0 ? `${road0.zh}·${sc0.tag}` : sc0.tag;
        this.push({ kind: 'scene', scene: { name: sc0.name, tag: tag0, place: sc0, ...(road0 ? { road: road0 } : {}) }, buffer: null, index: 0, region: region0, slots: this.slotsOf(sc0.big ? PLACE_SLOTS : PLACE_SLOTS / 2), border: 0, threshold: null, thresholdLength: 0 });
      }
    } else if (version === 10) {
      const len = this.chapterLenV10();
      const slots = len / this.slot;
      if (home !== 0) {
        // Explicit startBiome override (?biome=...) keeps the requested authored biome for chapter 0
        this.push({ kind: 'home', scene: null, buffer: null, index: 0, region: home, slots, border: 0, threshold: null, thresholdLength: 0 }, len);
      } else {
        // Default 0 km start: full-random scenic biome from startOf(seed)
        const sc0 = this.earth.sceneAt(1);
        const road0 = this.roads?.roadOf(0);
        const region0 = regionOfPlaceIn(this.seed, 0, sc0, road0, 0, 10);
        const tag0 = road0 ? `${road0.zh}·${sc0.tag}` : sc0.tag;
        this.push(
          { kind: 'scene', scene: { name: sc0.name, tag: tag0, place: sc0, ...(road0 ? { road: road0 } : {}) }, buffer: null, index: 0, region: region0, slots, border: 0, threshold: null, thresholdLength: 0 },
          len,
        );
      }
    } else {
      this.push({ kind: 'home', scene: null, buffer: null, index: 0, region: home, slots: this.slotsOf(PLACE_SLOTS), border: 0, threshold: null, thresholdLength: 0 });
    }
  }

  private slotsOf(n: number): number {
    return Math.max(1, Math.round(n * this.scale));
  }

  private chapterLenV10(): number {
    return Math.max(400, Math.round(CHAPTER_M_V10 * this.scale));
  }

  private push(p: Omit<EarthPiece, 'start' | 'end'>, length?: number): void {
    const last = this.pieces[this.pieces.length - 1];
    const start = last ? last.end : 0;
    const len = length ?? p.slots * this.slot;
    const piece: EarthPiece = { ...p, start, end: start + len };
    this.pieces.push(piece);
    this.chapters.push({ region: piece.region, length: piece.end - piece.start, border: piece.border, first: this.pieces.length - 1, end: this.pieces.length });
  }

  /** the next of the director's places laid on the road */
  private layOne(): void {
    const k = this.pieces.length;
    const sc = this.earth.sceneAt(k * 5000 + 1);
    const road = this.roads?.roadOf(k);
    const last = this.pieces[this.pieces.length - 1];
    if (this.version === 11) {
      // (a great place four stretches, a lesser two: every place a whole number of them, so that the land's
      // cross-sections, the water and the places by the road are laid on its own stretches and no neighbour's)
      const slots = this.slotsOf(sc.big ? PLACE_SLOTS : PLACE_SLOTS / 2);
      const region = regionOfPlaceIn(this.seed, k, sc, road, Math.round(last.end / this.slot), 11);
      // (within a belt two places blend over a third of the shorter, as neighbours of one country do; at a gate the
      // country changes within the gate's own length — a ridge and its tunnel, a pass, a bridge: world/gates.ts)
      const shorter = Math.min(slots * this.slot, last.end - last.start);
      const border = Math.min(this.widest, sc.gate ? Math.min(sc.soft ? GATE_SOFT_M : GATE_BLEND_M, BLEND_SHARE_V5 * shorter) : BLEND_SHARE_V5 * shorter);
      const tag = road ? `${road.zh}·${sc.tag}` : sc.tag;
      this.push({ kind: 'scene', scene: { name: sc.name, tag, place: sc, ...(road ? { road } : {}) }, buffer: null, index: k, region, slots, border, threshold: null, thresholdLength: 0 });
      return;
    }
    if (this.version === 10) {
      const firstSlot = Math.max(0, Math.ceil(last.end / this.slot - 0.5));
      const region = regionOfPlaceIn(this.seed, k, sc, road, firstSlot, 10);
      const len = this.chapterLenV10();
      const border = Math.min(this.widest, BLEND_SHARE_V10 * Math.min(len, last.end - last.start));
      const tag = road ? `${road.zh}·${sc.tag}` : sc.tag;
      this.push(
        { kind: 'scene', scene: { name: sc.name, tag, place: sc, ...(road ? { road } : {}) }, buffer: null, index: k, region, slots: len / this.slot, border, threshold: null, thresholdLength: 0 },
        len,
      );
      return;
    }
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
 * The dealer of world version 9 (Milestone 3: 20 km gentle start) and version 10 (forwarded via DEALER_V10 proxy
 * in rules.ts when deal.rules.version >= 10: 1.7 km compact chapters, 25% border blend, 0 km random biome start).
 */
export const DEALER_V9: ChapterDealer = {
  first(deal) {
    const version: EarthVersion = deal.rules.version >= 11 ? 11 : deal.rules.version >= 10 ? 10 : 9;
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), version).chapter(0));
  },
  next(deal) {
    const version: EarthVersion = deal.rules.version >= 11 ? 11 : deal.rules.version >= 10 ? 10 : 9;
    return dealt(earthRoad(deal.seed, deal.scale, deal.rules.slot, deal.startRegion, deal.rules.transition(deal.scale), version).chapter(deal.regions.length));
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
