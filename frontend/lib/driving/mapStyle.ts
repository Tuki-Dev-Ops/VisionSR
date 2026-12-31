import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";
import type { Theme } from "@/hooks/useTheme";

/**
 * A quiet basemap: real OpenStreetMap geometry with nothing competing with the cars.
 *
 * Tiles come from OpenFreeMap, which needs no key. The palette is deliberately close to
 * monochrome so that colour on this screen always means something (signal, risk, route).
 */
const PALETTES = {
  dark: {
    ground: "#15171b",
    green: "#18201c",
    water: "#131c28",
    minor: "#22252b",
    major: "#2a2d34",
    building: "#5b6372",
    label: "#9a9da5",
    halo: "#15171b",
  },
  light: {
    ground: "#eceef1",
    green: "#dfe7df",
    water: "#cfdbe8",
    minor: "#ffffff",
    major: "#ffffff",
    building: "#b9c0cb",
    label: "#5c616b",
    halo: "#eceef1",
  },
} as const;

export const BUILDINGS_LAYER = "buildings";
export const LABELS_LAYER = "road-names";

/** Road width in pixels that matches `metres` on the ground at Seoul's latitude. */
const metres = (width: number): ExpressionSpecification => {
  const pixelsAt = (zoom: number) =>
    (width * 512 * 2 ** zoom) / (40_075_017 * Math.cos((37.5 * Math.PI) / 180));
  return ["interpolate", ["exponential", 2], ["zoom"], 12, pixelsAt(12), 20, pixelsAt(20)];
};

export function mapStyle(theme: Theme): StyleSpecification {
  const c = PALETTES[theme];
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      osm: {
        type: "vector",
        url: "https://tiles.openfreemap.org/planet",
        attribution: "OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors",
      },
    },
    light: { anchor: "map", position: [1.4, 210, 35], intensity: theme === "dark" ? 0.35 : 0.12 },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": c.ground } },
      {
        id: "green",
        type: "fill",
        source: "osm",
        "source-layer": "landcover",
        paint: { "fill-color": c.green },
      },
      {
        id: "water",
        type: "fill",
        source: "osm",
        "source-layer": "water",
        paint: { "fill-color": c.water },
      },
      {
        id: "roads-minor",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        filter: ["match", ["get", "class"], ["minor", "service"], true, false],
        layout: { "line-cap": "round" },
        paint: { "line-color": c.minor, "line-width": metres(6) },
      },
      {
        id: "roads-major",
        type: "line",
        source: "osm",
        "source-layer": "transportation",
        filter: [
          "match",
          ["get", "class"],
          ["motorway", "trunk", "primary", "secondary", "tertiary"],
          true,
          false,
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": c.major, "line-width": metres(13) },
      },
      {
        id: BUILDINGS_LAYER,
        type: "fill-extrusion",
        source: "osm",
        "source-layer": "building",
        minzoom: 14,
        paint: {
          "fill-extrusion-color": c.building,
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 10],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-vertical-gradient": true,
        },
      },
      {
        id: LABELS_LAYER,
        type: "symbol",
        source: "osm",
        "source-layer": "transportation_name",
        filter: ["!=", ["get", "class"], "service"],
        layout: {
          "symbol-placement": "line",
          "text-pitch-alignment": "viewport",
          "text-field": ["coalesce", ["get", "name"], ""],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
        },
        paint: {
          "text-color": c.label,
          "text-halo-color": c.halo,
          "text-halo-width": 1.5,
        },
      },
    ],
  };
}
