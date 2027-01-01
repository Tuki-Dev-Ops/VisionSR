"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import * as React from "react";
import type { Theme } from "@/hooks/useTheme";
import { apiUrl } from "@/lib/api";
import { BUILDINGS_LAYER, LABELS_LAYER, mapStyle } from "@/lib/driving/mapStyle";
import { loadCity } from "@/lib/driving/models";
import { degrees, drivenPath } from "@/lib/driving/routeMap";
import type { Drive, Point } from "@/lib/driving/world";
import { useDrivingStore } from "@/store/drivingStore";

export function RouteMap({ drive, theme }: { drive: Drive; theme: Theme }) {
  const host = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const toLonLat = degrees(drive.origin);
    const project = ([x, y]: Point) => toLonLat(x, y);
    const route = drivenPath(drive).map(project);
    const style = mapStyle(theme);
    const barriers = drive.barriers ?? [];
    if (barriers.length) {
      style.sources.barriers = {
        type: "geojson",
        data: { type: "FeatureCollection", features: barriers.map(({ line, kind }) => ({
          type: "Feature", properties: { kind },
          geometry: line.length === 1
            ? { type: "Point", coordinates: project(line[0]) }
            : { type: "LineString", coordinates: line.map(project) },
        })) },
      };
      style.layers.push(
        { id: "walls", source: "barriers", type: "line", minzoom: 15,
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": "#db9759", "line-width": 2 } },
        { id: "gates", source: "barriers", type: "circle", minzoom: 15,
          filter: ["==", ["geometry-type"], "Point"],
          paint: { "circle-color": "#db9759", "circle-radius": 3 } },
      );
    }
    style.sources.elevation = {
      type: "raster-dem",
      tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      encoding: "terrarium",
      tileSize: 256,
      maxzoom: 15,
      attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Elevation data</a>',
    };
    style.terrain = { source: "elevation", exaggeration: 1 };
    for (const { x, y, url, bounds: [w, s, e, n] } of drive.imagery ?? []) {
      const id = `satellite-${x}-${y}`;
      style.sources[id] = {
        type: "image",
        url: url ?? apiUrl(`/driving/drives/${encodeURIComponent(drive.id)}/imagery/${x}/${y}`),
        coordinates: [toLonLat(w, n), toLonLat(e, n), toLonLat(e, s), toLonLat(w, s)],
      };
      style.layers.splice(3, 0, { id, type: "raster", source: id });
    }
    if (drive.trees?.length) {
      style.sources.trees = {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "MultiPoint", coordinates: drive.trees.map(project) },
        },
      };
      style.layers.push({
        id: "trees",
        type: "circle",
        source: "trees",
        minzoom: 14,
        paint: {
          "circle-color": theme === "dark" ? "#65ae80" : "#388454",
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 1, 18, 5],
          "circle-pitch-alignment": "map",
        },
      });
    }
    maplibregl.setWorkerUrl(new URL("/maplibre-gl-worker.mjs", location.origin).href);
    const map = new maplibregl.Map({
      container: host.current!,
      style,
      center: route[0],
      zoom: 16,
      pitch: 45,
      attributionControl: drive.imagery?.length ? { customAttribution: drive.satellite?.credit ?? "국토교통부 브이월드" } : {},
    });
    map.addControl(new maplibregl.NavigationControl(), "bottom-left");
    let active = true;
    map.on("load", () => {
      // Use the same footprint rings, courtyards and elevation offsets as the chase view.
      void loadCity(drive.id, drive.survey).then((city) => {
        if (!active || !city.length) return;
        map.addSource("volumes", {
          type: "geojson",
          data: { type: "FeatureCollection", features: city.map(({ ring, holes, h, low }) => ({
            type: "Feature", properties: { h, low: low ?? 0 },
            geometry: { type: "Polygon", coordinates: [ring, ...(holes ?? [])].map(points =>
              [...points, points[0]].map(project)) },
          })) },
        });
        map.addLayer({ id: "volumes", source: "volumes", type: "fill-extrusion",
          paint: { "fill-extrusion-height": ["get", "h"], "fill-extrusion-base": ["get", "low"],
            "fill-extrusion-color": theme === "dark" ? "#5b6372" : "#b9c0cb" },
        }, LABELS_LAYER);
        map.setLayoutProperty(BUILDINGS_LAYER, "visibility", "none");
      }).catch(() => console.warn("Local building layer unavailable"));
      map.addSource("route", {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route } },
      });
      map.addLayer({
        id: "route",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#3e8bff", "line-width": 5 },
      });
    });

    const [lon, lat] = route[0];
    const label = drive.footage ? "촬영 시작점 (추정)" : "경로 시작점";
    const pin = new maplibregl.Marker({ color: "#f59e0b" }).setLngLat(route[0])
      .setPopup(new maplibregl.Popup({ offset: 38 }).setText(label)).addTo(map);
    pin.getElement().setAttribute("aria-label", label);
    const car = document.createElement("div");
    car.setAttribute("aria-label", "현재 차량");
    car.className = "size-4 rounded-full border-2 border-white bg-[#3e8bff] shadow-md";
    const marker = new maplibregl.Marker({ element: car }).setLngLat(route[0]).addTo(map);
    let follow = true;
    map.on("dragstart", () => { follow = false; });
    const move = () => {
      const { frame } = useDrivingStore.getState();
      const position = frame ? toLonLat(frame.ego.x, frame.ego.y) : route[0];
      marker.setLngLat(position);
      if (follow) map.setCenter(position);
    };
    const controls = document.createElement("div");
    controls.className = "hud absolute bottom-10 left-14 z-10 flex gap-3 rounded-lg px-3 py-2 text-xs";
    const start = document.createElement("button");
    start.textContent = `📍 ${label} · ${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    start.onclick = () => {
      follow = false;
      map.flyTo({ center: route[0], zoom: 17 });
    };
    const resume = document.createElement("button");
    resume.textContent = "차량 추적";
    resume.onclick = () => { map.stop(); follow = true; move(); };
    controls.append(start, resume);
    map.getContainer().append(controls);
    move();
    const unsubscribe = useDrivingStore.subscribe((state, previous) => {
      if (state.frame !== previous.frame) move();
    });
    return () => {
      active = false;
      unsubscribe();
      controls.remove();
      pin.remove();
      marker.remove();
      map.remove();
    };
  }, [drive, theme]);

  return <div ref={host} role="region" aria-label="Map of the route" className="!absolute inset-0" />;
}
