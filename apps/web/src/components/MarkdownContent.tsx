import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { LegacyMeta } from '@sandox-memo/shared';

interface MarkdownContentProps {
  content: string;
  legacyMeta?: LegacyMeta | null;
  onJumpEntry?: (entryId: string) => void;
}

/**
 * Transform Obsidian wikilinks [[target|alias]] into markdown links with a custom
 * `wikilink:` scheme so ReactMarkdown renders them as soft pills without raw HTML injection.
 */
function preprocessWikilinks(md: string): string {
  return md.replace(/\[\[([^\]]+)\]\]/g, (_match, inner: string) => {
    const pipeIdx = inner.indexOf('|');
    const target = (pipeIdx !== -1 ? inner.slice(0, pipeIdx) : inner).trim();
    const label = (pipeIdx !== -1 ? inner.slice(pipeIdx + 1) : inner).trim();
    return `[${label}](wikilink://${encodeURIComponent(target)})`;
  });
}

export const MarkdownContent: React.FC<MarkdownContentProps> = ({
  content,
  legacyMeta,
  onJumpEntry,
}) => {
  const processed = useMemo(() => preprocessWikilinks(content), [content]);

  const resolvedMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const wl of legacyMeta?.wikilinks ?? []) {
      if (wl.resolvedEntryId) {
        map.set(wl.target, wl.resolvedEntryId);
      }
    }
    return map;
  }, [legacyMeta]);

  if (!content.trim()) return null;

  return (
    <div className="memo-prose text-[#111827] dark:text-[#F3F4F6]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => url}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith('wikilink://')) {
              const target = decodeURIComponent(href.slice('wikilink://'.length));
              const resolvedEntryId = resolvedMap.get(target);
              if (resolvedEntryId && onJumpEntry) {
                return (
                  <button
                    type="button"
                    onClick={() => onJumpEntry(resolvedEntryId)}
                    className="inline-flex items-center px-1.5 py-0.5 mx-0.5 text-[0.82em] rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition cursor-pointer"
                    title={`跳转至关联日记：${target}`}
                  >
                    {children}
                  </button>
                );
              }
              return (
                <span
                  className="inline-flex items-center px-1.5 py-0.5 mx-0.5 text-[0.82em] rounded bg-gray-100 dark:bg-white/[0.06] text-gray-600 dark:text-gray-400 border border-gray-200/80 dark:border-white/10"
                  title={`Obsidian 笔记引用：${target}`}
                >
                  {children}
                </span>
              );
            }

            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
};
