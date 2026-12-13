import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { gcj02ToWgs84, wgs84ToGcj02, type MapTileProvider } from '@sandox-memo/shared';
import { useAuth } from '../context/AuthContext.js';
import { useTheme } from '../context/ThemeContext.js';

interface MiniMapPickerProps {
  latitude: number | null;
  longitude: number | null;
  onChange: (coords: { latitude: number; longitude: number }) => void;
  height?: number;
}

function getPickerTile(provider: MapTileProvider, theme: 'light' | 'dark') {
  if (provider === 'amap') {
    return {
      url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
      subdomains: ['1', '2', '3', '4'],
      needsGcj02: true,
      darkFilter: theme === 'dark',
    };
  }
  if (provider === 'osm') {
    return {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      subdomains: ['a', 'b', 'c'],
      needsGcj02: false,
      darkFilter: theme === 'dark',
    };
  }
  return {
    url:
      theme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    subdomains: ['a', 'b', 'c', 'd'],
    needsGcj02: false,
    darkFilter: false,
  };
}

export const MiniMapPicker: React.FC<MiniMapPickerProps> = ({
  latitude,
  longitude,
  onChange,
  height = 220,
}) => {
  const { status } = useAuth();
  const { resolved: theme } = useTheme();
  const provider: MapTileProvider = status?.mapTileProvider ?? 'amap';
  const tile = getPickerTile(provider, theme);

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const initialWgs: [number, number] =
      latitude != null && longitude != null ? [latitude, longitude] : [30.0000, 104.0000];
    const displayCenter: [number, number] = tile.needsGcj02
      ? (() => {
          const g = wgs84ToGcj02(initialWgs[0], initialWgs[1]);
          return [g.lat, g.lng];
        })()
      : initialWgs;

    const map = L.map(el, {
      center: displayCenter,
      zoom: latitude != null && longitude != null ? 14 : 11,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer(tile.url, { subdomains: tile.subdomains, maxZoom: 18 }).addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      const clickLat = ev.latlng.lat;
      const clickLng = ev.latlng.lng;
      const wgs = tile.needsGcj02
        ? gcj02ToWgs84(clickLat, clickLng)
        : { lat: clickLat, lng: clickLng };
      onChangeRef.current({
        latitude: Number(wgs.lat.toFixed(6)),
        longitude: Number(wgs.lng.toFixed(6)),
      });
    });

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 120);

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, [tile.url, tile.needsGcj02]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (latitude != null && longitude != null) {
      const display: [number, number] = tile.needsGcj02
        ? (() => {
            const g = wgs84ToGcj02(latitude, longitude);
            return [g.lat, g.lng];
          })()
        : [latitude, longitude];

      if (!markerRef.current) {
        markerRef.current = L.circleMarker(display, {
          radius: 8,
          color: '#FFFFFF',
          weight: 2.5,
          fillColor: '#0D9488',
          fillOpacity: 1,
        }).addTo(map);
      } else {
        markerRef.current.setLatLng(display);
      }
      map.panTo(display, { animate: true });
    } else if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }
  }, [latitude, longitude, tile.needsGcj02]);

  return (
    <div className="space-y-1">
      <div
        ref={containerRef}
        style={{ height }}
        className={`w-full rounded-lg overflow-hidden border border-[#DCEAE6] dark:border-[#1F2F36] ${
          tile.darkFilter ? 'amap-dark-tiles' : ''
        }`}
      />
      <div className="flex items-center justify-between text-[11px] text-gray-400 tabular-nums">
        <span>点击地图选点（自动保存为 WGS-84 坐标）</span>
        {latitude != null && longitude != null ? (
          <span>
            {latitude.toFixed(5)}, {longitude.toFixed(5)}
          </span>
        ) : (
          <span>未选点</span>
        )}
      </div>
    </div>
  );
};
