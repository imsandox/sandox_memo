import React, { useEffect, useState } from 'react';
import { Loader2, MapPin, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { MissingGeoEntryDTO, SavedPlaceDTO } from '@sandox-memo/shared';
import { api, ApiError } from '../../lib/api.js';
import { MiniMapPicker } from '../MiniMapPicker.js';

interface Props {
  onFlash: (msg: string, isError?: boolean) => void;
}

export const PlacesAndGeoSection: React.FC<Props> = ({ onFlash }) => {
  const [places, setPlaces] = useState<SavedPlaceDTO[]>([]);
  const [missingEntries, setMissingEntries] = useState<MissingGeoEntryDTO[]>([]);
  const [backfilling, setBackfilling] = useState(false);

  // New place form
  const [alias, setAlias] = useState('');
  const [keywords, setKeywords] = useState('');
  const [location, setLocation] = useState('');
  const [city, setCity] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [geocodingPlace, setGeocodingPlace] = useState(false);

  // Manual fix for a missing-geo entry
  const [fixingEntry, setFixingEntry] = useState<MissingGeoEntryDTO | null>(null);
  const [fixLat, setFixLat] = useState<number | null>(null);
  const [fixLng, setFixLng] = useState<number | null>(null);
  const [fixPlaceName, setFixPlaceName] = useState('');
  const [fixCity, setFixCity] = useState('');
  const [savingFix, setSavingFix] = useState(false);

  const loadAll = async () => {
    const [pRes, mRes] = await Promise.all([
      api.getPlaces().catch(() => ({ items: [] })),
      api.getMissingGeoEntries(100).catch(() => ({ items: [], total: 0 })),
    ]);
    setPlaces(pRes.items);
    setMissingEntries(mRes.items);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleGeocodeNewPlace = async () => {
    const q = location.trim() || alias.trim();
    if (!q) return;
    setGeocodingPlace(true);
    try {
      const res = await api.geocode(q);
      const best = res.candidates[0];
      if (best) {
        setLatitude(best.latitude);
        setLongitude(best.longitude);
        if (best.city) setCity(best.city);
        onFlash(`已解析坐标：${best.city || ''} ${best.placeName || ''}`);
      } else {
        onFlash('未能解析到坐标，请在下方地图点击选点', true);
      }
    } catch (e) {
      onFlash(e instanceof ApiError ? e.message : '解析失败', true);
    } finally {
      setGeocodingPlace(false);
    }
  };

  const handleCreatePlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alias.trim() || latitude == null || longitude == null) {
      onFlash('请填写别名并在地图上选择或解析坐标', true);
      return;
    }
    try {
      await api.createPlace({
        alias: alias.trim(),
        keywords: keywords
          .split(/[,，、\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        location: location.trim() || alias.trim(),
        city: city.trim() || null,
        latitude,
        longitude,
      });
      setAlias('');
      setKeywords('');
      setLocation('');
      setCity('');
      setLatitude(null);
      setLongitude(null);
      await loadAll();
      onFlash('常用地点别名已保存');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '保存失败', true);
    }
  };

  const handleDeletePlace = async (p: SavedPlaceDTO) => {
    if (!window.confirm(`确定删除常用地点「${p.alias}」吗？`)) return;
    try {
      await api.deletePlace(p.id);
      await loadAll();
      onFlash('已删除常用地点');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '删除失败', true);
    }
  };

  const handleBatchBackfill = async () => {
    setBackfilling(true);
    try {
      const res = await api.backfillGeocode(30);
      await loadAll();
      onFlash(
        `批量补全完成：处理 ${res.processed} 条，成功 ${res.resolved} 条，失败 ${res.failed} 条，剩余 ${res.remaining} 条`
      );
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '批量补全失败', true);
    } finally {
      setBackfilling(false);
    }
  };

  const handleSaveManualFix = async () => {
    if (!fixingEntry || fixLat == null || fixLng == null) {
      onFlash('请在地图上点击选择坐标', true);
      return;
    }
    setSavingFix(true);
    try {
      await api.updateEntry(fixingEntry.id, {
        latitude: fixLat,
        longitude: fixLng,
        placeName: fixPlaceName.trim() || null,
        city: fixCity.trim() || fixingEntry.city || null,
      });
      setFixingEntry(null);
      await loadAll();
      onFlash('历史条目坐标已手动修正');
    } catch (err) {
      onFlash(err instanceof ApiError ? err.message : '保存坐标失败', true);
    } finally {
      setSavingFix(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Saved Places Management */}
      <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-indigo-500" />
            常用地点别名（Saved Places）
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            维护“家”“公司”“老家”等口语化别名与精确坐标，Web 写日记与未来 CLI / AI Agent 自动识别地点时均优先匹配
          </p>
        </div>

        <form onSubmit={handleCreatePlace} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="别名（如 家、老家、公司）"
              className="px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
            />
            <input
              type="text"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="同义词（逗号分隔，如 家里,在家,某小区家）"
              className="px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="详细地址（用于解析坐标）"
                className="flex-1 px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
              />
              <button
                type="button"
                disabled={geocodingPlace}
                onClick={() => void handleGeocodeNewPlace()}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400 shrink-0"
              >
                {geocodingPlace ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                解析
              </button>
            </div>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="所属城市（如 示例市）"
              className="px-3 py-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
            />
          </div>

          <MiniMapPicker
            latitude={latitude}
            longitude={longitude}
            onChange={({ latitude: lat, longitude: lng }) => {
              setLatitude(lat);
              setLongitude(lng);
            }}
            height={190}
          />

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition"
          >
            <Plus className="w-3.5 h-3.5" />
            添加常用地点
          </button>
        </form>

        <div className="divide-y divide-[#E5E7EB] dark:divide-[#232830] text-xs pt-2">
          {places.length === 0 ? (
            <div className="py-4 text-center text-gray-400">尚未添加常用地点别名</div>
          ) : (
            places.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{p.alias}</span>
                    {p.city && (
                      <span className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-white/[0.06] text-[11px] text-gray-500">
                        {p.city}
                      </span>
                    )}
                    {p.keywords.length > 0 && (
                      <span className="text-[11px] text-gray-400 truncate">
                        同义词：{p.keywords.join(' / ')}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-400 tabular-nums mt-0.5">
                    {p.location || p.placeName} · ({p.latitude.toFixed(5)}, {p.longitude.toFixed(5)})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeletePlace(p)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Missing Geocode Backfill & Manual Fix */}
      <section className="rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">
              历史地点地理编码补全（缺失坐标：{missingEntries.length} 条）
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              包含地点文本但缺少 WGS-84 坐标的日记，可一键批量补全或逐条在地图上手动点选修正
            </p>
          </div>
          {missingEntries.length > 0 && (
            <button
              type="button"
              disabled={backfilling}
              onClick={() => void handleBatchBackfill()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium shrink-0 transition"
            >
              {backfilling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              一键批量补全
            </button>
          )}
        </div>

        {fixingEntry && (
          <div className="rounded-xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold">
                手动修正：{fixingEntry.entryDate} · {fixingEntry.location}
              </span>
              <button
                type="button"
                onClick={() => setFixingEntry(null)}
                className="text-gray-400 hover:text-gray-700"
              >
                取消
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={fixPlaceName}
                onChange={(e) => setFixPlaceName(e.target.value)}
                placeholder="标准化地名（可选）"
                className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#0B0D10]"
              />
              <input
                type="text"
                value={fixCity}
                onChange={(e) => setFixCity(e.target.value)}
                placeholder="所属城市（如 示例市）"
                className="px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#0B0D10]"
              />
            </div>
            <MiniMapPicker
              latitude={fixLat}
              longitude={fixLng}
              onChange={({ latitude: lat, longitude: lng }) => {
                setFixLat(lat);
                setFixLng(lng);
              }}
              height={200}
            />
            <button
              type="button"
              disabled={savingFix || fixLat == null || fixLng == null}
              onClick={() => void handleSaveManualFix()}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium"
            >
              {savingFix ? '保存中...' : '保存坐标'}
            </button>
          </div>
        )}

        {missingEntries.length === 0 ? (
          <div className="py-4 text-xs text-emerald-600 dark:text-emerald-400 text-center">
            所有含地点的日记均已具备精确坐标
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7EB] dark:divide-[#232830] text-xs max-h-72 overflow-y-auto">
            {missingEntries.map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium tabular-nums text-indigo-600 dark:text-indigo-400">
                      {item.entryDate}
                    </span>
                    <span className="truncate font-medium">{item.location}</span>
                  </div>
                  {item.excerpt && (
                    <p className="text-[11px] text-gray-400 truncate mt-0.5">{item.excerpt}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFixingEntry(item);
                    setFixLat(null);
                    setFixLng(null);
                    setFixPlaceName('');
                    setFixCity(item.city || '');
                  }}
                  className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400 shrink-0"
                >
                  地图选点
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
