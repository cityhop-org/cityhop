// Made from building.schema.json by make schema. Change that file, not this one.

export type Corner = [number, number];
/**
 * Who says it, such as osm or usgs-laser. rule: our own guess.
 */
export type Source = string;
/**
 * The day, month or year the value was true, not when we downloaded it. Left out when the source does not say.
 */
export type When = string;
/**
 * recorded: an official record. mapped: a person drew it. seen: read from a street photo.
 */
export type Sure = 'measured' | 'recorded' | 'mapped' | 'seen' | 'estimated';

/**
 * Our best answer for one building, with the source of each value. A field that is missing means nobody knows. See docs/world.md.
 */
export interface Building {
  /**
   * What this is, and the version of this description.
   */
  schema: 'building/1';
  /**
   * OpenStreetMap's own: osm:w123 for a simple outline, osm:r123 for a relation, osm:r123/2 for its second part, by size.
   */
  id: string;
  /**
   * The corners as [longitude, latitude], with the map's own digits. The first is not repeated. A courtyard is reached by a cut from the outer wall, as pipeline/relations.py makes it.
   */
  outline: {
    value: [Corner, Corner, Corner, ...Corner[]];
    source: Source;
    date?: When;
    sure: Sure;
  };
  name?: {
    value: string;
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * The same five as in docs/tile-format.md.
   */
  kind: {
    value: 'office' | 'house' | 'townhouses' | 'shop' | 'place';
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * Which place, when kind is place, and only then. The types of docs/tile-format.md.
   */
  place?: {
    value:
      | 'canopy'
      | 'store'
      | 'roof'
      | 'brick_office'
      | 'church'
      | 'worship'
      | 'parking'
      | 'fast_food'
      | 'bank'
      | 'market'
      | 'school'
      | 'fire_station'
      | 'hotel'
      | 'tower'
      | 'flats';
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * Metres from the middle of the slope the building stands on to the top of its walls. Not to the top of the roof.
   */
  wall_height_m: {
    value: number;
    source: Source;
    date?: When;
    sure: Sure;
  };
  roof_shape?: {
    value: 'flat' | 'gable' | 'hip';
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * Metres from the top of the walls to the ridge.
   */
  roof_rise_m?: {
    value: number;
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * Direction of the ridge in degrees from east, counter-clockwise. A ridge has no front, so it stays below 180.
   */
  ridge_deg?: {
    value: number;
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * Only from a photo. A made-up colour is not a fact and stays out.
   */
  roof_colour?: {
    value: string;
    source: Source;
    date?: When;
    sure: Sure;
  };
  /**
   * What the outside is made of. The same seven as w in docs/tile-format.md.
   */
  wall?: {
    value: 'siding' | 'brick' | 'brick_and_siding' | 'block' | 'stucco' | 'vinyl' | 'stone';
    source: Source;
    date?: When;
    sure: Sure;
  };
  year_built?: {
    value: number;
    source: Source;
    date?: When;
    sure: Sure;
  };
}
