import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet.markercluster';
import {
  Calendar,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Route as RouteIcon,
  Tag,
  X,
} from 'lucide-react';
import {
  wgs84ToGcj02,
  type CalendarStatsDTO,
  type MapPointDTO,
  type MapTileProvider,
  type TagDTO,
} from '@sandox-memo/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.js';
import { useTheme } from '../context/ThemeContext.js';
import { MiniCalendar } from '../components/MiniCalendar.js';

type TimeRangeMode = 'all' | 'year' | 'month' | 'day' | 'custom';

function getTileConfig(provider: MapTileProvider, theme: 'light' | 'dark'): {
  url: string;
  attribution: string;
  subdomains: string | string[];
  needsGcj02: boolean;
  darkCssFilter: boolean;
} {
  if (provider === 'amap') {
    return {
      url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
      attribution: '&copy; 高德地图',
      subdomains: ['1', '2', '3', '4'],
      needsGcj02: true,
      darkCssFilter: theme === 'dark',
    };
  }
  if (provider === 'osm') {
    return {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; OpenStreetMap contributors',
      subdomains: ['a', 'b', 'c'],
      needsGcj02: false,
      darkCssFilter: theme === 'dark',
    };
  }
  // CartoDB Positron (light) / Dark Matter (dark)
  return {
    url:
      theme === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: ['a', 'b', 'c', 'd'],
    needsGcj02: false,
    darkCssFilter: false,
  };
}

function toDisplayLatLng(lat: number, lng: number, needsGcj02: boolean): [number, number] {
  if (!needsGcj02) return [lat, lng];
  const gcj = wgs84ToGcj02(lat, lng);
  return [gcj.lat, gcj.lng];
}

export const MapPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { status } = useAuth();
  const { resolved: theme } = useTheme();

  const initialDate = searchParams.get('date');
  const [mode, setMode] = useState<TimeRangeMode>(initialDate ? 'day' : 'all');
  const [selectedDate, setSelectedDate] = useState<string | null>(initialDate);
  const [calYear, setCalYear] = useState<number>(
    initialDate ? Number(initialDate.slice(0, 4)) : new Date().getFullYear()
  );
  const [calMonth, setCalMonth] = useState<number>(
    initialDate ? Number(initialDate.slice(5, 7)) : new Date().getMonth() + 1
  );
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [routeMode, setRouteMode] = useState<boolean>(false);
  const [tileProvider, setTileProvider] = useState<MapTileProvider>(
    status?.mapTileProvider ?? 'amap'
  );

  const [points, setPoints] = useState<MapPointDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [calendarStats, setCalendarStats] = useState<CalendarStatsDTO | null>(null);
  const [tags, setTags] = useState<TagDTO[]>([]);

  // Active selection driven by clicking a marker or cluster on the map
  const [focusedPoints, setFocusedPoints] = useState<MapPointDTO[] | null>(null);
  const [activePointId, setActivePointId] = useState<string | null>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const clusterLayerRef = useRef<L.MarkerClusterGroup | null>(null);
  const routeLayerRef = useRef<L.Polyline | null>(null);

  // Load calendar stats & tags
  useEffect(() => {
    api
      .getStatsCalendar()
      .then((res) => {
        setCalendarStats(res);
        if (!initialDate) {
          // Default calendar to most recent date that has geo coordinates
          const latestGeoDate = Object.entries(res.days)
            .filter(([, v]) => v.hasGeo)
            .map(([d]) => d)
            .sort()
            .reverse()[0];
          if (latestGeoDate) {
            setCalYear(Number(latestGeoDate.slice(0, 4)));
            setCalMonth(Number(latestGeoDate.slice(5, 7)));
          }
        }
      })
      .catch(() => {});
    api.getTags().then((r) => setTags(r.items)).catch(() => {});
  }, [initialDate]);

  // Fetch map points based on active mode & filters
  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const query =
      mode === 'day' && selectedDate
        ? { date: selectedDate, tags: selectedTags }
        : mode === 'month'
          ? { year: calYear, month: calMonth, tags: selectedTags }
          : mode === 'year'
            ? { year: calYear, tags: selectedTags }
            : mode === 'custom'
              ? { from: customFrom || undefined, to: customTo || undefined, tags: selectedTags }
              : { tags: selectedTags };

    api
      .getMapPoints(query)
      .then((res) => {
        if (!cancelled) {
          setPoints(res.items);
          setFocusedPoints(null);
        }
      })
      .catch(() => {
        if (!cancelled) setPoints([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, selectedDate, calYear, calMonth, customFrom, customTo, selectedTags]);

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [30.0000, 104.0000], // default center
      zoom: 5,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      clusterLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  const tileCfg = useMemo(() => getTileConfig(tileProvider, theme), [tileProvider, theme]);

  // Update tile layer when provider or theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const layer = L.tileLayer(tileCfg.url, {
      attribution: tileCfg.attribution,
      subdomains: tileCfg.subdomains,
      maxZoom: 18,
    });
    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [tileCfg]);

  // Render markers, clusters, and optional route polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (clusterLayerRef.current) {
      map.removeLayer(clusterLayerRef.current);
      clusterLayerRef.current = null;
    }
    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current);
      routeLayerRef.current = null;
    }

    const clusterGroup = L.markerClusterGroup({
      maxClusterRadius: 46,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: false,
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        const size = count >= 100 ? 44 : count >= 20 ? 38 : 32;
        return L.divIcon({
          html: `<div class="smemo-cluster" style="width:${size}px;height:${size}px">${count}</div>`,
          className: '',
          iconSize: L.point(size, size),
        });
      },
    });

    const markerCoords: [number, number][] = [];

    for (const pt of points) {
      const displayCoord = toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02);
      markerCoords.push(displayCoord);

      const isActive = pt.id === activePointId;
      const pinHtml = pt.thumbMediaId
        ? `<div class="smemo-pin ${isActive ? 'active' : ''}"><img src="/api/v1/media/${pt.thumbMediaId}/thumb" alt="" /></div>`
        : `<div class="smemo-pin ${isActive ? 'active' : ''}"><span class="smemo-pin-dot"></span></div>`;

      const icon = L.divIcon({
        html: pinHtml,
        className: '',
        iconSize: L.point(28, 28),
        iconAnchor: L.point(14, 14),
      });

      const marker = L.marker(displayCoord, { icon });
      (marker as unknown as { __memoPoint: MapPointDTO }).__memoPoint = pt;

      marker.bindTooltip(
        `<div style="font-size:12px"><b>${pt.entryDate}</b> · ${pt.placeName || pt.city || pt.location || ''}</div>`,
        { direction: 'top', offset: [0, -14] }
      );

      marker.on('click', () => {
        setActivePointId(pt.id);
        setFocusedPoints([pt]);
        // Map drives calendar: sync calendar month to clicked point's date
        setCalYear(Number(pt.entryDate.slice(0, 4)));
        setCalMonth(Number(pt.entryDate.slice(5, 7)));
        setMobilePanelOpen(true);
      });

      clusterGroup.addLayer(marker);
    }

    clusterGroup.on('clustermouseover', (ev: L.LeafletEvent) => {
      const cluster = (ev as unknown as { layer: L.MarkerCluster }).layer;
      const childPoints = cluster
        .getAllChildMarkers()
        .map((m) => (m as unknown as { __memoPoint?: MapPointDTO }).__memoPoint)
        .filter((p): p is MapPointDTO => Boolean(p))
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
      const photoPt = childPoints.find((p) => p.thumbMediaId);
      const topCity = childPoints[0]?.city || childPoints[0]?.placeName || '';
      const imgHtml = photoPt?.thumbMediaId
        ? `<img src="/api/v1/media/${photoPt.thumbMediaId}/thumb" alt="" style="width:44px;height:44px;border-radius:8px;object-fit:cover;flex-shrink:0;" />`
        : '';
      const html = `<div style="display:flex;align-items:center;gap:8px;font-size:12px;">${imgHtml}<div><div style="font-weight:600">${childPoints.length} 条足迹${topCity ? ` · ${topCity}` : ''}</div><div style="opacity:0.75;font-size:11px">${childPoints[childPoints.length - 1]?.entryDate ?? ''} ~ ${childPoints[0]?.entryDate ?? ''}</div></div></div>`;
      cluster.bindTooltip(html, { direction: 'top', offset: [0, -16] }).openTooltip();
    });

    clusterGroup.on('clusterclick', (ev: L.LeafletEvent) => {
      const cluster = (ev as unknown as { layer: L.MarkerCluster }).layer;
      const childMarkers = cluster.getAllChildMarkers();
      const childPoints = childMarkers
        .map((m) => (m as unknown as { __memoPoint?: MapPointDTO }).__memoPoint)
        .filter((p): p is MapPointDTO => Boolean(p))
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate));

      setFocusedPoints(childPoints);
      setMobilePanelOpen(true);

      if (map.getZoom() < 12) {
        cluster.zoomToBounds({ padding: [48, 48] });
      }
    });

    clusterGroup.addTo(map);
    clusterLayerRef.current = clusterGroup;

    // Route polyline (chronologically ordered)
    if (routeMode && markerCoords.length >= 2) {
      const polyline = L.polyline(markerCoords, {
        color: '#4F46E5',
        weight: 2.5,
        opacity: 0.78,
        dashArray: '6 6',
      }).addTo(map);
      routeLayerRef.current = polyline;
    }

    // Fit map view smoothly to points
    if (markerCoords.length === 1 && markerCoords[0]) {
      map.flyTo(markerCoords[0], 13, { duration: 0.7 });
    } else if (markerCoords.length > 1) {
      const bounds = L.latLngBounds(markerCoords);
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 13 });
    }
  }, [points, tileCfg.needsGcj02, routeMode, activePointId]);

  const handleCalendarSelectDate = (date: string) => {
    setSelectedDate(date);
    setMode('day');
    setSearchParams({ date });
  };

  const handleFocusPoint = (pt: MapPointDTO) => {
    setActivePointId(pt.id);
    const map = mapRef.current;
    if (map) {
      const coord = toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02);
      map.flyTo(coord, Math.max(map.getZoom(), 14), { duration: 0.65 });
    }
  };

  const toggleTag = (tagName: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagName) ? prev.filter((t) => t !== tagName) : [...prev, tagName]
    );
  };

  const listToDisplay = focusedPoints ?? [...points].reverse();

  const renderSidePanel = () => (
    <div className="flex flex-col h-full">
      {/* Mode Switcher */}
      <div className="p-3 border-b border-[#E5E7EB] dark:border-[#232830] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-indigo-500" />
            足迹日历联动
          </span>
          <span className="text-[11px] text-gray-400 tabular-nums">
            {loading ? '加载中...' : `${points.length} 个点位`}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1 text-[11px]">
          {(
            [
              ['all', '全部'],
              ['year', '按年'],
              ['month', '按月'],
              ['day', '按日'],
              ['custom', '范围'],
            ] as Array<[TimeRangeMode, string]>
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                if (m !== 'day') setSearchParams({});
              }}
              className={`py-1 rounded-md font-medium transition ${
                mode === m
                  ? 'bg-indigo-600 text-white'
                  : 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === 'custom' && (
          <div className="flex items-center gap-1.5 text-xs">
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="flex-1 px-2 py-1 rounded border border-[#E5E7EB] dark:border-[#232830] bg-transparent text-xs tabular-nums"
            />
            <span className="text-gray-400">~</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="flex-1 px-2 py-1 rounded border border-[#E5E7EB] dark:border-[#232830] bg-transparent text-xs tabular-nums"
            />
          </div>
        )}

        <MiniCalendar
          year={calYear}
          month={calMonth}
          selectedDate={mode === 'day' ? selectedDate : null}
          calendarStats={calendarStats}
          highlightGeoOnly
          onMonthChange={(y, m) => {
            setCalYear(y);
            setCalMonth(m);
            if (mode === 'all') setMode('month');
          }}
          onSelectDate={handleCalendarSelectDate}
          onSelectMonth={(y, m) => {
            setCalYear(y);
            setCalMonth(m);
            setMode('month');
          }}
        />
      </div>

      {/* Location / Date Entries List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-gray-500 dark:text-gray-400">
            {focusedPoints
              ? `所选地点记录 (${focusedPoints.length})`
              : `当前范围足迹 (${points.length})`}
          </span>
          {focusedPoints && (
            <button
              type="button"
              onClick={() => {
                setFocusedPoints(null);
                setActivePointId(null);
              }}
              className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              显示全部
            </button>
          )}
        </div>

        {listToDisplay.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-400">
            当前时间或标签范围内暂无带坐标的足迹点
          </div>
        ) : (
          listToDisplay.slice(0, 80).map((pt) => (
            <div
              key={pt.id}
              onClick={() => handleFocusPoint(pt)}
              className={`rounded-xl p-2.5 border transition cursor-pointer ${
                activePointId === pt.id
                  ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                  : 'border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] hover:border-gray-300 dark:hover:border-[#323945]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {pt.thumbMediaId && (
                  <img
                    src={`/api/v1/media/${pt.thumbMediaId}/thumb`}
                    alt=""
                    loading="lazy"
                    className="w-12 h-12 rounded-lg object-cover shrink-0 border border-black/5"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1 text-[11px] text-gray-400 tabular-nums">
                    <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                      {pt.entryDate}
                      {pt.entryTime ? ` ${pt.entryTime}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/?date=${pt.entryDate}`);
                      }}
                      className="inline-flex items-center gap-0.5 text-gray-400 hover:text-indigo-600"
                      title="在时间轴打开当天"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-xs font-medium text-[#111827] dark:text-[#F3F4F6] truncate mt-0.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-indigo-500 shrink-0" />
                    {pt.placeName || pt.city || pt.location}
                  </div>
                  {pt.excerpt && (
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-2 mt-1">
                      {pt.excerpt}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100vh-3.25rem-3.5rem)] lg:h-screen flex flex-col lg:flex-row relative overflow-hidden">
      {/* Main Interactive Map Canvas */}
      <div className="relative flex-1 min-h-0">
        {/* Floating Top Controls */}
        <div className="absolute top-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          {/* Tag Overlay Filter Pills */}
          <div className="pointer-events-auto flex items-center gap-1.5 bg-white/92 dark:bg-[#13161B]/92 backdrop-blur-md border border-[#E5E7EB] dark:border-[#232830] rounded-xl px-2.5 py-1.5 shadow-sm max-w-full overflow-x-auto">
            <Tag className="w-3.5 h-3.5 text-gray-400 shrink-0" />
            {tags.map((t) => {
              const active = selectedTags.includes(t.name);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggleTag(t.name)}
                  className={`shrink-0 px-2 py-0.5 rounded-md text-xs transition ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  #{t.name}
                </button>
              );
            })}
            {selectedTags.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedTags([])}
                className="shrink-0 p-0.5 text-gray-400 hover:text-gray-700"
                title="清除标签"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right Map Controls: Route Mode, Tile Source, Mobile Drawer */}
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRouteMode((r) => !r)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border shadow-sm transition ${
                routeMode
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-white/92 dark:bg-[#13161B]/92 border-[#E5E7EB] dark:border-[#232830] text-gray-700 dark:text-gray-200 hover:border-indigo-400'
              }`}
              title="按时间顺序绘制行程轨迹折线"
            >
              <RouteIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">轨迹连线</span>
            </button>

            <div className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-white/92 dark:bg-[#13161B]/92 border border-[#E5E7EB] dark:border-[#232830] shadow-sm text-xs">
              <Layers className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={tileProvider}
                onChange={(e) => setTileProvider(e.target.value as MapTileProvider)}
                className="bg-transparent focus:outline-none text-xs cursor-pointer"
                title="切换地图底图源（自动处理 WGS-84/GCJ-02 坐标）"
              >
                <option value="amap" className="dark:bg-[#13161B]">
                  高德地图
                </option>
                <option value="carto" className="dark:bg-[#13161B]">
                  Carto 极简
                </option>
                <option value="osm" className="dark:bg-[#13161B]">
                  OpenStreetMap
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setMobilePanelOpen(true)}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-medium shadow-sm"
            >
              <Calendar className="w-3.5 h-3.5" />
              日历 ({points.length})
            </button>
          </div>
        </div>

        {loading && (
          <div className="absolute bottom-4 left-4 z-[400] px-3 py-1.5 rounded-full bg-white/90 dark:bg-[#13161B]/90 border border-[#E5E7EB] dark:border-[#232830] text-xs flex items-center gap-1.5 shadow-sm">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
            加载足迹...
          </div>
        )}

        <div
          ref={mapContainerRef}
          className={`w-full h-full ${tileCfg.darkCssFilter ? 'amap-dark-tiles' : ''}`}
        />
      </div>

      {/* Desktop Right Calendar & Entries Sidebar */}
      <aside className="hidden lg:block w-[330px] shrink-0 border-l border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]">
        {renderSidePanel()}
      </aside>

      {/* Mobile Bottom Sheet Drawer */}
      {mobilePanelOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[500] bg-black/40 flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobilePanelOpen(false);
          }}
        >
          <div className="w-full h-[76vh] rounded-t-2xl bg-[#FAFAFA] dark:bg-[#0B0D10] border-t border-[#E5E7EB] dark:border-[#232830] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E5E7EB] dark:border-[#232830]">
              <span className="text-xs font-semibold">足迹日历与记录</span>
              <button
                type="button"
                onClick={() => setMobilePanelOpen(false)}
                className="p-1 text-gray-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{renderSidePanel()}</div>
          </div>
        </div>
      )}
    </div>
  );
};
