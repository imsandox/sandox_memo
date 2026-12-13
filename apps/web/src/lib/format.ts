const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatDateHeading(dateStr: string): {
  year: string;
  monthDay: string;
  weekday: string;
  full: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
  const weekday = WEEKDAYS[dt.getDay()] ?? '';
  return {
    year: String(y),
    monthDay: `${m}月${d}日`,
    weekday,
    full: `${y} 年 ${m} 月 ${d} 日 · ${weekday}`,
  };
}

export function formatNumber(n: number): string {
  return n.toLocaleString('zh-CN');
}

export function getTodayMonthDay(): string {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function formatSourceLabel(source: string): string {
  switch (source) {
    case 'import_dayone':
      return 'DayOne';
    case 'import_obsidian_monthly':
    case 'import_obsidian_daily':
      return 'Obsidian';
    case 'cli':
      return 'CLI';
    case 'app':
      return 'App';
    default:
      return 'Web';
  }
}
