import React from 'react';
import { Clock, Cloud, MapPin, Pencil, Pin, Trash2 } from 'lucide-react';
import type { EntryDTO } from '@sandox-memo/shared';
import { useLightbox } from '../context/LightboxContext.js';
import { MarkdownContent } from './MarkdownContent.js';
import { formatSourceLabel } from '../lib/format.js';

interface EntryCardProps {
  entry: EntryDTO;
  onTagClick?: (tagName: string) => void;
  onCityClick?: (city: string) => void;
  onLocationMapClick?: (entry: EntryDTO) => void;
  onJumpEntry?: (entryId: string) => void;
  showDateBadge?: boolean;
  onDateClick?: (date: string) => void;
  onEdit?: (entry: EntryDTO) => void;
  onDelete?: (entry: EntryDTO) => void;
  onTogglePin?: (entry: EntryDTO) => void;
}

export const EntryCard: React.FC<EntryCardProps> = ({
  entry,
  onTagClick,
  onCityClick,
  onLocationMapClick,
  onJumpEntry,
  showDateBadge = false,
  onDateClick,
  onEdit,
  onDelete,
  onTogglePin,
}) => {
  const { openLightbox } = useLightbox();

  const mediaCount = entry.media.length;
  const gridClass =
    mediaCount === 1
      ? 'grid-cols-1 max-w-md'
      : mediaCount === 2 || mediaCount === 4
        ? 'grid-cols-2 max-w-xl'
        : 'grid-cols-3 max-w-2xl';

  const handleOpenPhoto = (idx: number) => {
    openLightbox(
      entry.media.map((m) => ({
        id: m.id,
        url: m.url,
        thumbUrl: m.thumbUrl,
        filename: m.filename,
        entryDate: entry.entryDate,
        entryExcerpt: entry.contentPlain.slice(0, 120),
        location: entry.placeName || entry.city || entry.location,
        caption: m.caption,
      })),
      idx
    );
  };

  const hasActions = Boolean(onEdit || onDelete || onTogglePin);
  const hasMeta =
    showDateBadge ||
    entry.entryTime ||
    entry.weather ||
    entry.location ||
    entry.city ||
    entry.pinned ||
    hasActions;

  return (
    <article className="group rounded-xl bg-white dark:bg-[#13161B] border border-[#E5E7EB] dark:border-[#232830] px-4 py-3.5 sm:px-5 sm:py-4 transition-colors hover:border-gray-300 dark:hover:border-[#323945]">
      {/* Top Meta Bar */}
      {hasMeta && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#6B7280] dark:text-gray-400 mb-2">
          {showDateBadge && (
            <button
              type="button"
              onClick={() => onDateClick?.(entry.entryDate)}
              className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline tabular-nums"
            >
              {entry.entryDate}
            </button>
          )}

          {entry.entryTime && (
            <span className="inline-flex items-center gap-1 tabular-nums text-gray-500 dark:text-gray-400">
              <Clock className="w-3 h-3 opacity-75" />
              {entry.entryTime}
            </span>
          )}

          {(entry.placeName || entry.city || entry.location) && (
            <button
              type="button"
              onClick={() => {
                if (entry.latitude !== null && entry.longitude !== null && onLocationMapClick) {
                  onLocationMapClick(entry);
                } else if (entry.city && onCityClick) {
                  onCityClick(entry.city);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100/90 dark:bg-white/[0.05] hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 dark:hover:text-indigo-300 transition max-w-[260px] truncate"
              title={entry.location ?? entry.city ?? undefined}
            >
              <MapPin className="w-3 h-3 shrink-0 text-indigo-500/80" />
              <span className="truncate">
                {entry.city && entry.placeName && entry.placeName !== entry.city
                  ? `${entry.city} · ${entry.placeName}`
                  : entry.city || entry.placeName || entry.location}
              </span>
            </button>
          )}

          {entry.weather && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-100/90 dark:bg-white/[0.05]">
              <Cloud className="w-3 h-3 opacity-70" />
              {entry.weather}
            </span>
          )}

          {entry.pinned && (
            <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400">
              <Pin className="w-3 h-3 fill-current" />
            </span>
          )}

          <div className="ml-auto flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
            <span className="text-[11px] text-gray-400 dark:text-gray-600 mr-1 hidden sm:inline">
              {formatSourceLabel(entry.source)}
            </span>
            {onTogglePin && (
              <button
                type="button"
                onClick={() => onTogglePin(entry)}
                className={`p-1 rounded-md transition ${
                  entry.pinned
                    ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                    : 'text-gray-400 hover:text-amber-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]'
                }`}
                title={entry.pinned ? '取消标星' : '标星置顶'}
              >
                <Pin className={`w-3.5 h-3.5 ${entry.pinned ? 'fill-current' : ''}`} />
              </button>
            )}
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(entry)}
                className="p-1 rounded-md text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition"
                title="编辑日记"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(entry)}
                className="p-1 rounded-md text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                title="移入回收站"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Title */}
      {entry.title && (
        <h3 className="text-base font-semibold text-[#111827] dark:text-[#F3F4F6] mb-1.5">
          {entry.title}
        </h3>
      )}

      {/* Markdown Body */}
      <MarkdownContent
        content={entry.contentMd}
        legacyMeta={entry.legacyMeta}
        onJumpEntry={onJumpEntry}
      />

      {/* Media Grid */}
      {mediaCount > 0 && (
        <div className={`mt-3 grid gap-2 ${gridClass}`}>
          {entry.media.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleOpenPhoto(idx)}
              className={`relative overflow-hidden rounded-lg bg-gray-100 dark:bg-white/[0.04] border border-black/5 dark:border-white/5 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 cursor-zoom-in ${
                mediaCount === 1 ? 'max-h-[420px]' : 'aspect-square'
              }`}
            >
              <img
                src={m.thumbUrl}
                alt={m.caption || m.filename}
                loading="lazy"
                className={
                  mediaCount === 1
                    ? 'w-full h-auto max-h-[420px] object-cover hover:scale-[1.01] transition-transform duration-200'
                    : 'w-full h-full object-cover hover:scale-105 transition-transform duration-200'
                }
              />
            </button>
          ))}
        </div>
      )}

      {/* Tags Row */}
      {entry.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {entry.tags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              onClick={() => onTagClick?.(tag.name)}
              className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-300 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300 transition"
            >
              <span className="opacity-55 mr-0.5">#</span>
              {tag.name}
            </button>
          ))}
        </div>
      )}
    </article>
  );
};
