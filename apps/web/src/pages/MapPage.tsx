import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet.markercluster';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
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
  type EntryDetailDTO,
  type MapPointDTO,
  type MapTileProvider,
  type TagDTO,
} from '@sandox-memo/shared';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.js';
import { useTheme } from '../context/ThemeContext.js';
import { MiniCalendar } from '../components/MiniCalendar.js';
import { EntryCard } from '../components/EntryCard.js';

type TimeRangeMode = 'all' | 'year' | 'month' | 'day' | 'custom';
type ListScope = 'viewport' | 'all';

interface FocusedSelection {
  kind: 'point' | 'cluster';
  points: MapPointDTO[];
  label: string;
}

const LIST_PAGE_SIZE = 80;

function createPinIcon(pt: MapPointDTO, isActive: boolean): L.DivIcon {
  const pinHtml = pt.thumbMediaId
    ? `<div class="smemo-pin ${isActive ? 'active' : ''}"><img src="/api/v1/media/${pt.thumbMediaId}/thumb" alt="" /></div>`
    : `<div class="smemo-pin ${isActive ? 'active' : ''}"><span class="smemo-pin-dot"></span></div>`;

  return L.divIcon({
    html: pinHtml,
    className: '',
    iconSize: L.point(28, 28),
    iconAnchor: L.point(14, 14),
  });
}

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
  const [focusedSelection, setFocusedSelection] = useState<FocusedSelection | null>(null);
  const [listScope, setListScope] = useState<ListScope>('viewport');
  const [viewportBounds, setViewportBounds] = useState<L.LatLngBounds | null>(null);
  const [activePointId, setActivePointId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(LIST_PAGE_SIZE);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  // Entry detail preview modal when clicking an item in the sidebar list
  const [modalPoint, setModalPoint] = useState<MapPointDTO | null>(null);
  const [modalEntry, setModalEntry] = useState<EntryDetailDTO | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const clusterLayerRef = useRef<L.MarkerClusterGroup | null>(null);
  const routeLayerRef = useRef<L.Polyline | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const pointsByIdRef = useRef<Map<string, MapPointDTO>>(new Map());
  const entryCacheRef = useRef<Map<string, EntryDetailDTO>>(new Map());
  const activePointIdRef = useRef<string | null>(null);
  const prevActivePointIdRef = useRef<string | null>(null);
  const lastFittedPointsRef = useRef<MapPointDTO[] | null>(null);

  const latestGeoDate = useMemo(() => {
    if (!calendarStats) return null;
    return (
      Object.entries(calendarStats.days)
        .filter(([, v]) => v.hasGeo)
        .map(([d]) => d)
        .sort()
        .reverse()[0] ?? null
    );
  }, [calendarStats]);

  // Load calendar stats & tags
  useEffect(() => {
    api
      .getStatsCalendar()
      .then((res) => {
        setCalendarStats(res);
        if (!initialDate) {
          // Default calendar to most recent date that has geo coordinates
          const latest = Object.entries(res.days)
            .filter(([, v]) => v.hasGeo)
            .map(([d]) => d)
            .sort()
            .reverse()[0];
          if (latest) {
            setCalYear(Number(latest.slice(0, 4)));
            setCalMonth(Number(latest.slice(5, 7)));
          }
        }
      })
      .catch(() => {});
    api.getTags().then((r) => setTags(r.items)).catch(() => {});
  }, [initialDate]);

  // Build stable query only from parameters actually used by the active mode
  const mapQuery = useMemo(() => {
    if (mode === 'day' && selectedDate) {
      return { date: selectedDate, tags: selectedTags };
    }
    if (mode === 'month') {
      return { year: calYear, month: calMonth, tags: selectedTags };
    }
    if (mode === 'year') {
      return { year: calYear, tags: selectedTags };
    }
    if (mode === 'custom') {
      return {
        from: customFrom || undefined,
        to: customTo || undefined,
        tags: selectedTags,
      };
    }
    return { tags: selectedTags };
  }, [mode, selectedDate, calYear, calMonth, customFrom, customTo, selectedTags]);

  const mapQueryKey = useMemo(() => JSON.stringify(mapQuery), [mapQuery]);

  // Fetch map points only when effective query changes
  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    api
      .getMapPoints(mapQuery)
      .then((res) => {
        if (!cancelled) {
          setPoints(res.items);
          setFocusedSelection(null);
          setActivePointId(null);
          setVisibleLimit(LIST_PAGE_SIZE);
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
    // mapQueryKey uniquely represents mapQuery so irrelevant calendar changes don't refetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapQueryKey]);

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

    const syncBounds = () => {
      setViewportBounds(map.getBounds());
    };
    map.on('moveend', syncBounds);
    map.on('zoomend', syncBounds);
    map.on('click', () => {
      setFocusedSelection(null);
      setActivePointId(null);
    });

    mapRef.current = map;
    setViewportBounds(map.getBounds());

    return () => {
      map.off('moveend', syncBounds);
      map.off('zoomend', syncBounds);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      clusterLayerRef.current = null;
      routeLayerRef.current = null;
      markersByIdRef.current.clear();
      pointsByIdRef.current.clear();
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

  // Render markers and clusters (decoupled from activePointId & routeMode)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (clusterLayerRef.current) {
      map.removeLayer(clusterLayerRef.current);
      clusterLayerRef.current = null;
    }
    markersByIdRef.current.clear();
    pointsByIdRef.current.clear();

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
    const currentActiveId = activePointIdRef.current;

    for (const pt of points) {
      const displayCoord = toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02);
      markerCoords.push(displayCoord);

      const isActive = pt.id === currentActiveId;
      const icon = createPinIcon(pt, isActive);
      const marker = L.marker(displayCoord, {
        icon,
        zIndexOffset: isActive ? 500 : 0,
      });
      (marker as unknown as { __memoPoint: MapPointDTO }).__memoPoint = pt;
      markersByIdRef.current.set(pt.id, marker);
      pointsByIdRef.current.set(pt.id, pt);

      marker.bindTooltip(
        `<div style="font-size:12px"><b>${pt.entryDate}</b> · ${pt.placeName || pt.city || pt.location || ''}</div>`,
        { direction: 'top', offset: [0, -14] }
      );

      marker.on('click', (ev: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(ev);
        setActivePointId(pt.id);
        setFocusedSelection({
          kind: 'point',
          points: [pt],
          label: pt.placeName || pt.city || pt.location || '所选地点',
        });
        setVisibleLimit(LIST_PAGE_SIZE);
        // Sync calendar view month without triggering refetch in all/custom/day/year modes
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
      L.DomEvent.stopPropagation(ev);
      const cluster = (ev as unknown as { layer: L.MarkerCluster }).layer;
      const childMarkers = cluster.getAllChildMarkers();
      const childPoints = childMarkers
        .map((m) => (m as unknown as { __memoPoint?: MapPointDTO }).__memoPoint)
        .filter((p): p is MapPointDTO => Boolean(p))
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate));
      const topCity = childPoints[0]?.city || childPoints[0]?.placeName || '';

      setActivePointId(null);
      setFocusedSelection({
        kind: 'cluster',
        points: childPoints,
        label: topCity ? `${topCity}附近聚合` : '所选聚合区域',
      });
      setVisibleLimit(LIST_PAGE_SIZE);

      if (map.getZoom() < 12) {
        cluster.zoomToBounds({ padding: [48, 48] });
      } else {
        setMobilePanelOpen(true);
      }
    });

    clusterGroup.addTo(map);
    clusterLayerRef.current = clusterGroup;

    // Only auto-fit bounds when the points dataset itself changes (not when switching tile providers)
    if (lastFittedPointsRef.current !== points) {
      lastFittedPointsRef.current = points;
      if (markerCoords.length === 1 && markerCoords[0]) {
        map.flyTo(markerCoords[0], 13, { duration: 0.7 });
      } else if (markerCoords.length > 1) {
        const bounds = L.latLngBounds(markerCoords);
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 13 });
      }
    }
    setViewportBounds(map.getBounds());
  }, [points, tileCfg.needsGcj02]);

  // Render optional route polyline independently without touching markers or map view
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current);
      routeLayerRef.current = null;
    }

    if (routeMode && points.length >= 2) {
      const coords = points.map((pt) =>
        toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02)
      );
      const polyline = L.polyline(coords, {
        color: '#0D9488',
        weight: 2.5,
        opacity: 0.78,
        dashArray: '6 6',
      }).addTo(map);
      routeLayerRef.current = polyline;
    }
  }, [points, tileCfg.needsGcj02, routeMode]);

  // Update active marker highlight in-place without rebuilding layers or refitting bounds
  useEffect(() => {
    activePointIdRef.current = activePointId;
    const prevId = prevActivePointIdRef.current;
    if (prevId && prevId !== activePointId) {
      const prevMarker = markersByIdRef.current.get(prevId);
      const prevPt = pointsByIdRef.current.get(prevId);
      if (prevMarker && prevPt) {
        prevMarker.setIcon(createPinIcon(prevPt, false));
        prevMarker.setZIndexOffset(0);
      }
    }
    if (activePointId) {
      const nextMarker = markersByIdRef.current.get(activePointId);
      const nextPt = pointsByIdRef.current.get(activePointId);
      if (nextMarker && nextPt) {
        nextMarker.setIcon(createPinIcon(nextPt, true));
        nextMarker.setZIndexOffset(500);
      }
    }
    prevActivePointIdRef.current = activePointId;
  }, [activePointId]);

  // Fetch full entry detail when preview modal opens
  useEffect(() => {
    if (!modalPoint) {
      setModalEntry(null);
      setModalError(null);
      setModalLoading(false);
      return;
    }

    const cached = entryCacheRef.current.get(modalPoint.id);
    if (cached) {
      setModalEntry(cached);
      setModalError(null);
      setModalLoading(false);
      return;
    }

    let cancelled = false;
    setModalLoading(true);
    setModalError(null);
    setModalEntry(null);

    api
      .getEntry(modalPoint.id)
      .then((detail) => {
        if (!cancelled) {
          entryCacheRef.current.set(modalPoint.id, detail);
          setModalEntry(detail);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setModalError('加载日记详情失败，请重试');
        }
      })
      .finally(() => {
        if (!cancelled) setModalLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [modalPoint]);

  // Close entry detail modal on Escape
  useEffect(() => {
    if (!modalPoint) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalPoint(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalPoint]);

  const handleModeSwitch = (nextMode: TimeRangeMode) => {
    setMode(nextMode);
    if (nextMode === 'day') {
      const fallbackDate = selectedDate ?? latestGeoDate;
      if (fallbackDate) {
        setSelectedDate(fallbackDate);
        setCalYear(Number(fallbackDate.slice(0, 4)));
        setCalMonth(Number(fallbackDate.slice(5, 7)));
        setSearchParams({ date: fallbackDate });
      }
    } else {
      setSearchParams({});
    }
  };

  const handleCalendarSelectDate = (date: string) => {
    setSelectedDate(date);
    setMode('day');
    setSearchParams({ date });
  };

  const handleFocusPoint = (pt: MapPointDTO) => {
    setActivePointId(pt.id);
    setModalPoint(pt);
    const map = mapRef.current;
    if (map) {
      const coord = toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02);
      map.flyTo(coord, Math.max(map.getZoom(), 14), { duration: 0.65 });
    }
  };

  const handleClearFocus = () => {
    setFocusedSelection(null);
    setActivePointId(null);
    setVisibleLimit(LIST_PAGE_SIZE);
  };

  const handleFitAllPoints = () => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;
    const coords = points.map((pt) =>
      toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02)
    );
    if (coords.length === 1 && coords[0]) {
      map.flyTo(coords[0], 13, { duration: 0.7 });
    } else if (coords.length > 1) {
      map.fitBounds(L.latLngBounds(coords), { padding: [50, 50], maxZoom: 13 });
    }
  };

  const toggleTag = (tagName: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagName) ? prev.filter((t) => t !== tagName) : [...prev, tagName]
    );
  };

  const allPointsDesc = useMemo(() => [...points].reverse(), [points]);

  const viewportPointsDesc = useMemo(() => {
    if (!viewportBounds) return allPointsDesc;
    return allPointsDesc.filter((pt) => {
      const [lat, lng] = toDisplayLatLng(pt.latitude, pt.longitude, tileCfg.needsGcj02);
      return viewportBounds.contains([lat, lng]);
    });
  }, [allPointsDesc, viewportBounds, tileCfg.needsGcj02]);

  const listToDisplay = focusedSelection
    ? focusedSelection.points
    : listScope === 'viewport'
      ? viewportPointsDesc
      : allPointsDesc;

  const modalIndex = useMemo(() => {
    if (!modalPoint) return -1;
    return listToDisplay.findIndex((p) => p.id === modalPoint.id);
  }, [modalPoint, listToDisplay]);

  const handleModalNavigate = (delta: -1 | 1) => {
    if (modalIndex < 0) return;
    const next = listToDisplay[modalIndex + delta];
    if (next) {
      handleFocusPoint(next);
    }
  };

  const renderSidePanel = () => (
    <div className="flex flex-col h-full">
      {/* Mode Switcher */}
      <div className="p-3 border-b border-[#DCEAE6] dark:border-[#1F2F36] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-teal-500" />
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
              onClick={() => handleModeSwitch(m)}
              className={`py-1 rounded-md font-medium transition ${
                mode === m
                  ? 'bg-teal-600 text-white'
                  : 'bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 hover:bg-teal-50 dark:hover:bg-teal-950/50'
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
              className="flex-1 px-2 py-1 rounded border border-[#DCEAE6] dark:border-[#1F2F36] bg-transparent text-xs tabular-nums"
            />
            <span className="text-gray-400">~</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="flex-1 px-2 py-1 rounded border border-[#DCEAE6] dark:border-[#1F2F36] bg-transparent text-xs tabular-nums"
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
        {focusedSelection ? (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-teal-700 dark:text-teal-300 truncate flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{focusedSelection.label}</span>
              <span className="tabular-nums shrink-0">({focusedSelection.points.length})</span>
            </span>
            <button
              type="button"
              onClick={handleClearFocus}
              className="shrink-0 text-[11px] text-teal-600 dark:text-teal-400 hover:underline"
            >
              {listScope === 'viewport' ? '返回当前视野' : '返回全部'}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center rounded-lg bg-gray-100 dark:bg-white/[0.06] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setListScope('viewport');
                  setVisibleLimit(LIST_PAGE_SIZE);
                }}
                className={`px-2 py-0.5 rounded-md font-medium transition tabular-nums ${
                  listScope === 'viewport'
                    ? 'bg-white dark:bg-[#111B20] text-teal-700 dark:text-teal-300 shadow-xs'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                当前视野 ({viewportPointsDesc.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setListScope('all');
                  setVisibleLimit(LIST_PAGE_SIZE);
                }}
                className={`px-2 py-0.5 rounded-md font-medium transition tabular-nums ${
                  listScope === 'all'
                    ? 'bg-white dark:bg-[#111B20] text-teal-700 dark:text-teal-300 shadow-xs'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                }`}
              >
                全部筛选 ({points.length})
              </button>
            </div>
            {points.length > 0 && listScope === 'viewport' && viewportPointsDesc.length < points.length && (
              <button
                type="button"
                onClick={handleFitAllPoints}
                className="shrink-0 text-[11px] text-gray-500 dark:text-gray-400 hover:text-teal-600 dark:hover:text-teal-400"
                title="缩放地图以显示当前筛选的全部足迹"
              >
                看全貌
              </button>
            )}
          </div>
        )}

        {listToDisplay.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-400 space-y-2">
            {points.length === 0 ? (
              <p>当前时间或标签范围内暂无带坐标的足迹点</p>
            ) : (
              <>
                <p>当前地图视野内暂无足迹（筛选结果共 {points.length} 条）</p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleFitAllPoints}
                    className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] hover:bg-teal-700 transition"
                  >
                    回到足迹全貌
                  </button>
                  <button
                    type="button"
                    onClick={() => setListScope('all')}
                    className="px-2.5 py-1 rounded-lg border border-[#DCEAE6] dark:border-[#1F2F36] text-[11px] text-gray-600 dark:text-gray-300 hover:border-teal-400 transition"
                  >
                    查看全部筛选
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            {listToDisplay.slice(0, visibleLimit).map((pt) => (
              <div
                key={pt.id}
                onClick={() => handleFocusPoint(pt)}
                className={`rounded-xl p-2.5 border transition cursor-pointer ${
                  activePointId === pt.id
                    ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/30'
                    : 'border-[#DCEAE6] dark:border-[#1F2F36] bg-white dark:bg-[#111B20] hover:border-gray-300 dark:hover:border-[#2D414A]'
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
                      <span className="font-semibold text-teal-600 dark:text-teal-400">
                        {pt.entryDate}
                        {pt.entryTime ? ` ${pt.entryTime}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/?date=${pt.entryDate}`);
                        }}
                        className="inline-flex items-center gap-0.5 text-gray-400 hover:text-teal-600"
                        title="在时间轴打开当天"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="text-xs font-medium text-[#0F1F33] dark:text-[#ECF4F3] truncate mt-0.5 flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-teal-500 shrink-0" />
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
            ))}
            {listToDisplay.length > visibleLimit && (
              <button
                type="button"
                onClick={() => setVisibleLimit((n) => n + LIST_PAGE_SIZE)}
                className="w-full py-2 rounded-xl border border-[#DCEAE6] dark:border-[#1F2F36] bg-white/70 dark:bg-[#111B20]/70 text-xs text-teal-600 dark:text-teal-400 hover:border-teal-400 transition tabular-nums"
              >
                加载更多（还有 {listToDisplay.length - visibleLimit} 条）
              </button>
            )}
          </>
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
          <div className="pointer-events-auto flex items-center gap-1.5 bg-white/92 dark:bg-[#111B20]/92 backdrop-blur-md border border-[#DCEAE6] dark:border-[#1F2F36] rounded-xl px-2.5 py-1.5 shadow-sm max-w-full overflow-x-auto">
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
                      ? 'bg-teal-600 text-white'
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
                  ? 'bg-teal-600 border-teal-600 text-white'
                  : 'bg-white/92 dark:bg-[#111B20]/92 border-[#DCEAE6] dark:border-[#1F2F36] text-gray-700 dark:text-gray-200 hover:border-teal-400'
              }`}
              title="按时间顺序绘制行程轨迹折线"
            >
              <RouteIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">轨迹连线</span>
            </button>

            <div className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-white/92 dark:bg-[#111B20]/92 border border-[#DCEAE6] dark:border-[#1F2F36] shadow-sm text-xs">
              <Layers className="w-3.5 h-3.5 text-gray-400" />
              <select
                value={tileProvider}
                onChange={(e) => setTileProvider(e.target.value as MapTileProvider)}
                className="bg-transparent focus:outline-none text-xs cursor-pointer"
                title="切换地图底图源（自动处理 WGS-84/GCJ-02 坐标）"
              >
                <option value="amap" className="dark:bg-[#111B20]">
                  高德地图
                </option>
                <option value="carto" className="dark:bg-[#111B20]">
                  Carto 极简
                </option>
                <option value="osm" className="dark:bg-[#111B20]">
                  OpenStreetMap
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setMobilePanelOpen(true)}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-medium shadow-sm"
            >
              <Calendar className="w-3.5 h-3.5" />
              日历 ({points.length})
            </button>
          </div>
        </div>

        {loading && (
          <div className="absolute bottom-4 left-4 z-[400] px-3 py-1.5 rounded-full bg-white/90 dark:bg-[#111B20]/90 border border-[#DCEAE6] dark:border-[#1F2F36] text-xs flex items-center gap-1.5 shadow-sm">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
            加载足迹...
          </div>
        )}

        <div
          ref={mapContainerRef}
          className={`w-full h-full ${tileCfg.darkCssFilter ? 'amap-dark-tiles' : ''}`}
        />
      </div>

      {/* Desktop Right Calendar & Entries Sidebar */}
      <aside className="hidden lg:block w-[330px] shrink-0 border-l border-[#DCEAE6] dark:border-[#1F2F36] bg-[#F4FAF8] dark:bg-[#0B1215]">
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
          <div className="w-full h-[76vh] rounded-t-2xl bg-[#F4FAF8] dark:bg-[#0B1215] border-t border-[#DCEAE6] dark:border-[#1F2F36] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#DCEAE6] dark:border-[#1F2F36]">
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

      {/* Entry Detail Preview Modal */}
      {modalPoint && (
        <div
          className="fixed inset-0 z-[600] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalPoint(null);
          }}
        >
          <div className="w-full max-w-2xl max-h-[85vh] rounded-2xl bg-[#F4FAF8] dark:bg-[#0B1215] border border-[#DCEAE6] dark:border-[#1F2F36] shadow-2xl flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#DCEAE6] dark:border-[#1F2F36] bg-white/80 dark:bg-[#111B20]/80">
              <div className="min-w-0 flex items-center gap-2 text-xs">
                <span className="font-semibold text-teal-600 dark:text-teal-400 tabular-nums shrink-0">
                  {modalPoint.entryDate}
                  {modalPoint.entryTime ? ` ${modalPoint.entryTime}` : ''}
                </span>
                {(modalPoint.placeName || modalPoint.city || modalPoint.location) && (
                  <span className="inline-flex items-center gap-1 text-gray-500 dark:text-gray-400 truncate">
                    <MapPin className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                    <span className="truncate">
                      {modalPoint.placeName || modalPoint.city || modalPoint.location}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {listToDisplay.length > 1 && modalIndex >= 0 && (
                  <div className="inline-flex items-center gap-0.5 mr-1 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                    <button
                      type="button"
                      disabled={modalIndex <= 0}
                      onClick={() => handleModalNavigate(-1)}
                      className="p-1 rounded-md hover:bg-gray-100 dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed transition"
                      title="上一条"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="px-1 text-[11px]">
                      {modalIndex + 1}/{listToDisplay.length}
                    </span>
                    <button
                      type="button"
                      disabled={modalIndex >= listToDisplay.length - 1}
                      onClick={() => handleModalNavigate(1)}
                      className="p-1 rounded-md hover:bg-gray-100 dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed transition"
                      title="下一条"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => navigate(`/?date=${modalPoint.entryDate}`)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition"
                  title="在时间轴打开当天"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">时间轴打开</span>
                </button>

                <button
                  type="button"
                  onClick={() => setModalPoint(null)}
                  className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.08] transition"
                  title="关闭 (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4">
              {modalLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
                  <Loader2 className="w-5 h-5 animate-spin text-teal-500" />
                  <span>正在加载日记内容...</span>
                </div>
              ) : modalError ? (
                <div className="py-10 text-center space-y-2.5">
                  <p className="text-xs text-rose-500">{modalError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      entryCacheRef.current.delete(modalPoint.id);
                      setModalPoint({ ...modalPoint });
                    }}
                    className="px-3 py-1 rounded-lg bg-teal-600 text-white text-xs hover:bg-teal-700 transition"
                  >
                    重试
                  </button>
                </div>
              ) : modalEntry ? (
                <EntryCard
                  entry={modalEntry}
                  showDateBadge
                  onDateClick={(date) => navigate(`/?date=${date}`)}
                  onTagClick={(tagName) => {
                    setSelectedTags((prev) =>
                      prev.includes(tagName) ? prev : [...prev, tagName]
                    );
                    setModalPoint(null);
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
