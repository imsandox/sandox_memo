import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  Eye,
  ImagePlus,
  Loader2,
  MapPin,
  PenLine,
  Pin,
  Search,
  Tag,
  X,
} from 'lucide-react';
import type {
  EntryDTO,
  GeocodeCandidateDTO,
  MediaDTO,
  SavedPlaceDTO,
  TagDTO,
} from '@sandox-memo/shared';
import { api, ApiError } from '../lib/api.js';
import { MarkdownContent } from './MarkdownContent.js';
import { MiniMapPicker } from './MiniMapPicker.js';

const DRAFT_STORAGE_KEY = 'smemo_composer_draft_v1';

interface ComposerDraft {
  entryDate: string;
  entryTime: string;
  title: string;
  contentMd: string;
  weather: string;
  location: string;
  placeName: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  pinned: boolean;
  tags: string[];
  media: MediaDTO[];
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface EntryComposerModalProps {
  open: boolean;
  editingEntry?: EntryDTO | null;
  allTags: TagDTO[];
  onClose: () => void;
  onSaved: (entry: EntryDTO) => void;
}

export const EntryComposerModal: React.FC<EntryComposerModalProps> = ({
  open,
  editingEntry,
  allTags,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(editingEntry);

  const [entryDate, setEntryDate] = useState(getTodayIso);
  const [entryTime, setEntryTime] = useState('');
  const [title, setTitle] = useState('');
  const [contentMd, setContentMd] = useState('');
  const [weather, setWeather] = useState('');
  const [location, setLocation] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [country, setCountry] = useState('');
  const [province, setProvince] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [mediaList, setMediaList] = useState<MediaDTO[]>([]);

  const [previewMode, setPreviewMode] = useState(false);
  const [metaExpanded, setMetaExpanded] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [places, setPlaces] = useState<SavedPlaceDTO[]>([]);
  const [geocoding, setGeocoding] = useState(false);
  const [geoCandidates, setGeoCandidates] = useState<GeocodeCandidateDTO[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load saved places when modal opens
  useEffect(() => {
    if (!open) return;
    api
      .getPlaces()
      .then((res) => setPlaces(res.items))
      .catch(() => {});
  }, [open]);

  // Initialize form state from editingEntry or draft
  useEffect(() => {
    if (!open) return;
    setError(null);
    setPreviewMode(false);
    setGeoCandidates([]);

    if (editingEntry) {
      setEntryDate(editingEntry.entryDate);
      setEntryTime(editingEntry.entryTime ?? '');
      setTitle(editingEntry.title ?? '');
      setContentMd(editingEntry.contentMd);
      setWeather(editingEntry.weather ?? '');
      setLocation(editingEntry.location ?? '');
      setPlaceName(editingEntry.placeName ?? '');
      setCountry(editingEntry.country ?? '');
      setProvince(editingEntry.province ?? '');
      setCity(editingEntry.city ?? '');
      setDistrict(editingEntry.district ?? '');
      setLatitude(editingEntry.latitude);
      setLongitude(editingEntry.longitude);
      setPinned(editingEntry.pinned);
      setSelectedTags(editingEntry.tags.map((t) => t.name));
      setMediaList(editingEntry.media);
      setMetaExpanded(
        Boolean(
          editingEntry.title ||
            editingEntry.weather ||
            editingEntry.location ||
            editingEntry.latitude != null ||
            editingEntry.pinned
        )
      );
      setShowMapPicker(false);
    } else {
      try {
        const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (raw) {
          const d = JSON.parse(raw) as Partial<ComposerDraft>;
          setEntryDate(d.entryDate || getTodayIso());
          setEntryTime(d.entryTime || '');
          setTitle(d.title || '');
          setContentMd(d.contentMd || '');
          setWeather(d.weather || '');
          setLocation(d.location || '');
          setPlaceName(d.placeName || '');
          setCity(d.city || '');
          setLatitude(d.latitude ?? null);
          setLongitude(d.longitude ?? null);
          setPinned(Boolean(d.pinned));
          setSelectedTags(Array.isArray(d.tags) ? d.tags : []);
          setMediaList(Array.isArray(d.media) ? d.media : []);
          setMetaExpanded(Boolean(d.title || d.weather || d.location || d.pinned));
        } else {
          resetForm();
        }
      } catch {
        resetForm();
      }
      setShowMapPicker(false);
    }

    setTimeout(() => textareaRef.current?.focus(), 60);
  }, [open, editingEntry]);

  // Auto-save draft for new entries
  useEffect(() => {
    if (!open || isEdit) return;
    const draft: ComposerDraft = {
      entryDate,
      entryTime,
      title,
      contentMd,
      weather,
      location,
      placeName,
      city,
      latitude,
      longitude,
      pinned,
      tags: selectedTags,
      media: mediaList,
    };
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota
    }
  }, [
    open,
    isEdit,
    entryDate,
    entryTime,
    title,
    contentMd,
    weather,
    location,
    placeName,
    city,
    latitude,
    longitude,
    pinned,
    selectedTags,
    mediaList,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const resetForm = () => {
    setEntryDate(getTodayIso());
    setEntryTime('');
    setTitle('');
    setContentMd('');
    setWeather('');
    setLocation('');
    setPlaceName('');
    setCountry('');
    setProvince('');
    setCity('');
    setDistrict('');
    setLatitude(null);
    setLongitude(null);
    setPinned(false);
    setSelectedTags([]);
    setTagInput('');
    setMediaList([]);
    setMetaExpanded(false);
  };

  if (!open) return null;

  const handleUploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|heic|avif)$/i.test(f.name));
    if (arr.length === 0) return;

    setUploading(true);
    setError(null);
    try {
      for (const file of arr) {
        const uploaded = await api.uploadMedia(file);
        setMediaList((prev) =>
          prev.some((m) => m.id === uploaded.id) ? prev : [...prev, uploaded]
        );
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '图片上传失败');
    } finally {
      setUploading(false);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSubmit();
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const val = contentMd;
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;

      if (e.shiftKey) {
        if (val.slice(lineStart, lineStart + 2) === '  ') {
          const next = val.slice(0, lineStart) + val.slice(lineStart + 2);
          setContentMd(next);
          requestAnimationFrame(() => {
            el.selectionStart = Math.max(lineStart, start - 2);
            el.selectionEnd = Math.max(lineStart, end - 2);
          });
        } else if (val[lineStart] === '\t') {
          const next = val.slice(0, lineStart) + val.slice(lineStart + 1);
          setContentMd(next);
          requestAnimationFrame(() => {
            el.selectionStart = Math.max(lineStart, start - 1);
            el.selectionEnd = Math.max(lineStart, end - 1);
          });
        }
      } else {
        const next = val.slice(0, lineStart) + '  ' + val.slice(lineStart);
        setContentMd(next);
        requestAnimationFrame(() => {
          el.selectionStart = start + 2;
          el.selectionEnd = end + 2;
        });
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void handleUploadFiles(imageFiles);
    }
  };

  const addTag = (raw: string) => {
    const name = raw.trim().replace(/^#(?:log\/)?/, '').trim();
    if (!name) return;
    setSelectedTags((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setTagInput('');
  };

  const handleGeocode = async () => {
    if (!location.trim()) return;
    setGeocoding(true);
    setError(null);
    try {
      const res = await api.geocode(location.trim());
      setGeoCandidates(res.candidates);
      if (res.candidates[0]) {
        applyCandidate(res.candidates[0]);
      } else {
        setError('未能自动解析到坐标，可展开下方地图手动点选');
        setShowMapPicker(true);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '地理编码失败');
    } finally {
      setGeocoding(false);
    }
  };

  const applyCandidate = (c: GeocodeCandidateDTO) => {
    setLatitude(c.latitude);
    setLongitude(c.longitude);
    if (c.placeName) setPlaceName(c.placeName);
    if (c.country) setCountry(c.country);
    if (c.province) setProvince(c.province);
    if (c.city) setCity(c.city);
    if (c.district) setDistrict(c.district);
  };

  const applySavedPlace = (p: SavedPlaceDTO) => {
    setLocation(p.location || p.alias);
    setPlaceName(p.placeName || p.alias);
    setCountry(p.country || '');
    setProvince(p.province || '');
    setCity(p.city || '');
    setDistrict(p.district || '');
    setLatitude(p.latitude);
    setLongitude(p.longitude);
    setGeoCandidates([]);
  };

  const moveMedia = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= mediaList.length) return;
    setMediaList((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      if (item) copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleSubmit = async () => {
    if (!contentMd.trim() && mediaList.length === 0) {
      setError('请写点内容或上传至少一张照片');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const payload = {
        entryDate,
        entryTime: entryTime.trim() || null,
        title: title.trim() || null,
        contentMd,
        weather: weather.trim() || null,
        location: location.trim() || null,
        placeName: placeName.trim() || null,
        country: country.trim() || null,
        province: province.trim() || null,
        city: city.trim() || null,
        district: district.trim() || null,
        latitude,
        longitude,
        autoGeocode: latitude == null || longitude == null,
        tags: selectedTags,
        mediaIds: mediaList.map((m) => m.id),
        pinned,
      };

      const saved =
        isEdit && editingEntry
          ? await api.updateEntry(editingEntry.id, payload)
          : await api.createEntry(payload);

      if (!isEdit) {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] rounded-2xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] shadow-2xl flex flex-col overflow-hidden"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files?.length) {
            void handleUploadFiles(e.dataTransfer.files);
          }
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E5E7EB] dark:border-[#232830]">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold">
              {isEdit ? '编辑日记' : '记录这一刻'}
            </span>
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="px-2 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] text-xs tabular-nums"
            />
            <input
              type="time"
              value={entryTime}
              onChange={(e) => setEntryTime(e.target.value)}
              placeholder="可选时间"
              className="px-2 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10] text-xs tabular-nums"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPreviewMode((p) => !p)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs transition ${
                previewMode
                  ? 'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                  : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              {previewMode ? <PenLine className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {previewMode ? '编辑' : '预览'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 px-3.5 py-2 text-xs text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Markdown Editor or Preview */}
          {previewMode ? (
            <div className="min-h-[160px] rounded-xl border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]/60 p-4">
              {title && <h3 className="text-base font-semibold mb-2">{title}</h3>}
              {contentMd.trim() ? (
                <MarkdownContent content={contentMd} />
              ) : (
                <p className="text-xs text-gray-400">暂无正文内容</p>
              )}
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={contentMd}
              onChange={(e) => setContentMd(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              onPaste={handlePaste}
              rows={7}
              placeholder="写下今天发生的事...（支持 Markdown、多级列表 Tab 缩进、直接粘贴或拖拽图片，Ctrl+Enter 保存）"
              className="w-full resize-y min-h-[150px] rounded-xl border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]/60 px-3.5 py-3 text-sm leading-relaxed focus:outline-none focus:border-indigo-500"
            />
          )}

          {/* Media Upload & Reorder */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void handleUploadFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-white dark:bg-[#13161B] hover:border-indigo-400 text-xs font-medium transition"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-indigo-500" />
                  )}
                  {uploading ? '上传处理中...' : '添加图片'}
                </button>
                <span className="text-[11px] text-gray-400">
                  支持粘贴剪贴板 / 拖拽多图（自动生成 WebP 缩略图并去重）
                </span>
              </div>
              {mediaList.length > 0 && (
                <span className="text-[11px] text-gray-400 tabular-nums">
                  已选 {mediaList.length} 张
                </span>
              )}
            </div>

            {mediaList.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {mediaList.map((m, idx) => (
                  <div
                    key={m.id}
                    className="group relative w-20 h-20 rounded-lg overflow-hidden border border-[#E5E7EB] dark:border-[#232830] bg-gray-100 dark:bg-white/[0.04]"
                  >
                    <img
                      src={m.thumbUrl}
                      alt={m.filename}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-black/65 flex items-center justify-between px-1 py-0.5 opacity-0 group-hover:opacity-100 transition">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveMedia(idx, -1)}
                        className="text-white disabled:opacity-30"
                        title="左移"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === mediaList.length - 1}
                        onClick={() => moveMedia(idx, 1)}
                        className="text-white disabled:opacity-30"
                        title="右移"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMediaList((prev) => prev.filter((x) => x.id !== m.id))}
                      className="absolute top-1 right-1 p-0.5 rounded-full bg-black/65 text-white hover:bg-rose-600 transition"
                      title="移除"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tags Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-gray-400" />
              {selectedTags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-xs font-medium"
                >
                  #{t}
                  <button
                    type="button"
                    onClick={() => setSelectedTags((prev) => prev.filter((x) => x !== t))}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addTag(tagInput);
                  }
                }}
                placeholder="输入标签回车新建..."
                className="px-2 py-0.5 text-xs bg-transparent focus:outline-none min-w-[130px]"
              />
            </div>

            {allTags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {allTags
                  .filter((t) => !selectedTags.includes(t.name))
                  .slice(0, 14)
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => addTag(t.name)}
                      className="px-2 py-0.5 rounded-md text-[11px] bg-gray-100 dark:bg-white/[0.05] text-gray-600 dark:text-gray-400 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 transition"
                    >
                      +{t.name}
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* Collapsible Optional Metadata */}
          <div className="rounded-xl border border-[#E5E7EB] dark:border-[#232830] overflow-hidden">
            <button
              type="button"
              onClick={() => setMetaExpanded((e) => !e)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-[#FAFAFA] dark:bg-[#0B0D10]/50 text-xs font-medium text-gray-600 dark:text-gray-300"
            >
              <span className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                地点与坐标、天气、标题、标星
                {(location || weather || pinned) && (
                  <span className="text-[11px] text-indigo-500">· 已填</span>
                )}
              </span>
              {metaExpanded ? (
                <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
              )}
            </button>

            {metaExpanded && (
              <div className="p-3.5 space-y-3 text-xs border-t border-[#E5E7EB] dark:border-[#232830]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="可选短标题"
                    className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
                  />
                  <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]">
                      <Cloud className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <input
                        type="text"
                        value={weather}
                        onChange={(e) => setWeather(e.target.value)}
                        placeholder="天气（如 22 °C 晴）"
                        className="w-full bg-transparent focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setPinned((p) => !p)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition shrink-0 ${
                        pinned
                          ? 'bg-amber-50 border-amber-300 text-amber-700 dark:bg-amber-950/50 dark:border-amber-700 dark:text-amber-300'
                          : 'border-[#E5E7EB] dark:border-[#232830] text-gray-500'
                      }`}
                    >
                      <Pin className={`w-3.5 h-3.5 ${pinned ? 'fill-current' : ''}`} />
                      标星
                    </button>
                  </div>
                </div>

                {/* Location & Geocoding */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={location}
                      onChange={(e) => {
                        setLocation(e.target.value);
                        // Clear manual coords when typing a brand new place so autoGeocode can run if user submits
                      }}
                      placeholder="地点（如 泉州洛伽寺 / 家 / 示例市示例公园）"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]"
                    />
                    <button
                      type="button"
                      disabled={geocoding || !location.trim()}
                      onClick={() => void handleGeocode()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400 disabled:opacity-50 shrink-0"
                    >
                      {geocoding ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      解析坐标
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMapPicker((s) => !s)}
                      className={`px-2.5 py-1.5 rounded-lg border shrink-0 transition ${
                        showMapPicker
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-700 dark:text-indigo-300'
                          : 'border-[#E5E7EB] dark:border-[#232830] hover:border-indigo-400'
                      }`}
                    >
                      地图选点
                    </button>
                  </div>

                  {/* Saved Places Quick Chips */}
                  {places.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-gray-400 mr-1">常用地点:</span>
                      {places.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => applySavedPlace(p)}
                          className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-white/[0.06] hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 text-[11px] transition"
                        >
                          {p.alias}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Geocode Candidates */}
                  {geoCandidates.length > 1 && (
                    <div className="space-y-1 bg-[#FAFAFA] dark:bg-[#0B0D10] p-2 rounded-lg border border-[#E5E7EB] dark:border-[#232830]">
                      <div className="text-[11px] text-gray-400">选择匹配的地理候选点：</div>
                      {geoCandidates.slice(0, 4).map((c, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            applyCandidate(c);
                            setGeoCandidates([]);
                          }}
                          className="w-full text-left px-2 py-1 rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] flex items-center justify-between"
                        >
                          <span className="truncate">
                            {c.placeName || c.formattedAddress} ({c.city || c.province || ''})
                          </span>
                          <span className="text-gray-400 tabular-nums shrink-0 ml-2">
                            {c.latitude.toFixed(4)}, {c.longitude.toFixed(4)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {latitude != null && longitude != null && (
                    <div className="flex items-center justify-between text-[11px] text-emerald-600 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1.5 rounded-lg">
                      <span className="tabular-nums">
                        已定位：{city ? `${city} · ` : ''}
                        {placeName || location || '自定义坐标'} ({latitude.toFixed(5)}, {longitude.toFixed(5)})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setLatitude(null);
                          setLongitude(null);
                        }}
                        className="text-gray-400 hover:text-rose-500 ml-2"
                      >
                        清除坐标
                      </button>
                    </div>
                  )}

                  {showMapPicker && (
                    <MiniMapPicker
                      latitude={latitude}
                      longitude={longitude}
                      onChange={({ latitude: lat, longitude: lng }) => {
                        setLatitude(lat);
                        setLongitude(lng);
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-[#E5E7EB] dark:border-[#232830] bg-[#FAFAFA] dark:bg-[#0B0D10]/60">
          <div className="text-[11px] text-gray-400">
            {!isEdit && (contentMd || mediaList.length > 0) ? '草稿已自动暂存' : 'Ctrl/⌘ + Enter 快速保存'}
          </div>
          <div className="flex items-center gap-2">
            {!isEdit && (contentMd || mediaList.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(DRAFT_STORAGE_KEY);
                  resetForm();
                }}
                className="px-3 py-1.5 rounded-lg text-xs text-gray-500 hover:text-rose-500"
              >
                清空草稿
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#232830] text-xs font-medium hover:bg-gray-100 dark:hover:bg-white/[0.05] transition"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving || uploading}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium transition"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isEdit ? '保存修改' : '发布日记'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
