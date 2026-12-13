import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseObsidianFile } from './parser.js';
import { runImport } from './importer.js';

describe('Obsidian 07_日记 Parser (4 historical formats)', () => {
  it('Rule A: parses 2013-2017 DayOne monthly outline with weather, dirty city prefix, and DayOne photos', () => {
    const sample = `---
date: 2026-04-07
---
* 2015.08.12 #date/2015 #date/0812
\t* DayOne
\t\t* 08:30 早起去示例公园跑步 #log/户外 #log/减重
\t\t\t* 天气：25 °C Partly Cloudy
\t\t\t* 地点：国示例省示例市某区示例路 1号
\t\t\t* 跑了五公里，状态不错
\t\t* 21:15 晚上回家吃火锅 #log/美食
\t\t\t* 地点：示例路 1号, 示例市, 示例省, 中国
\t* DayOne 照片
\t\t* ![img1.jpg|600](https://example.com/pic/p1.jpg)
\t\t* ![](https://example.com/pic/p2.jpg)
`;
    const res = parseObsidianFile('2015/201508_日记.md', '2015/201508_日记.md', sample);
    expect(res.rule).toBe('dayone');
    expect(res.entries).toHaveLength(2);
    expect(res.multiEntryPhotoDates).toEqual(['2015-08-12']);

    const [e1, e2] = res.entries;
    expect(e1?.entryDate).toBe('2015-08-12');
    expect(e1?.entryTime).toBe('08:30');
    expect(e1?.weather).toBe('25 °C Partly Cloudy');
    expect(e1?.city).toBe('示例市');
    expect(e1?.tags).toEqual(['户外', '减重']);
    expect(e1?.contentMd).toContain('早起去示例公园跑步');
    expect(e1?.contentMd).toContain('- 跑了五公里，状态不错');

    expect(e2?.entryTime).toBe('21:15');
    expect(e2?.city).toBe('示例市');
    expect(e2?.tags).toEqual(['美食']);
    expect(e2?.images).toHaveLength(2);
    expect(e2?.images[0]?.displayWidth).toBe(600);
  });

  it('Rule B: parses 2023-2026 monthly outline with nested lists, inline text+image, tags, wikilinks, and block IDs', () => {
    const sample = `---
date: 2026-04-07
---
* 2025.01.31 #date/2025 #date/0131 ^dab1e1
\t* 带娃去泉州洛伽寺看海 #log/旅行 #log/家庭
\t\t* 风特别大，参考 [[泉州攻略|攻略笔记]]
\t\t\t* 拍到落日
\t\t\t\t* 非常震撼
\t\t* ![image.png|600](https://example.com/pic/q1.png)
\t* 本月收支 ![](https://example.com/pic/q2.png) #log/收入 #折腾
`;
    const res = parseObsidianFile('2025/202501_日记.md', '2025/202501_日记.md', sample);
    expect(res.rule).toBe('monthly');
    expect(res.entries).toHaveLength(2);

    const [e1, e2] = res.entries;
    expect(e1?.entryDate).toBe('2025-01-31');
    expect(e1?.legacyMeta.blockId).toBe('dab1e1');
    expect(e1?.legacyMeta.wikilinks).toEqual([
      { raw: '[[泉州攻略|攻略笔记]]', target: '泉州攻略', alias: '攻略笔记' },
    ]);
    expect(e1?.tags).toEqual(['旅行', '家庭']);
    expect(e1?.images).toHaveLength(1);
    expect(e1?.images[0]?.displayWidth).toBe(600);
    expect(e1?.contentMd).toContain('  - 拍到落日');
    expect(e1?.contentMd).toContain('    - 非常震撼');
    expect(e1?.contentMd).not.toContain('#log/');

    // Inline text + image preserves text and extracts image
    expect(e2?.contentPlain).toBe('本月收支');
    expect(e2?.images).toHaveLength(1);
    expect(e2?.tags).toEqual(['收入', '折腾']);
  });

  it('Rule C: parses 2022 daily template file preserving code blocks and stripping empty sections', () => {
    const sample = `---
date: 2022-05-16
---
# 20220516_周一

## 今日任务
- [ ] 

## 杂记
* 折腾服务器脚本 #折腾 #00state/task
\`\`\`bash
docker compose up -d
\`\`\`
* ![shot.png|400](https://example.com/pic/shell.png)

## 反思
* 
`;
    const res = parseObsidianFile('2022/20220516_周一.md', '2022/20220516_周一.md', sample);
    expect(res.rule).toBe('daily');
    expect(res.entries).toHaveLength(1);
    const entry = res.entries[0]!;
    expect(entry.entryDate).toBe('2022-05-16');
    expect(entry.contentMd).not.toContain('## 今日任务');
    expect(entry.contentMd).not.toContain('## 反思');
    expect(entry.contentMd).toContain('## 杂记');
    expect(entry.contentMd).toContain('```bash');
    expect(entry.contentMd).toContain('docker compose up -d');
    expect(entry.tags).toEqual(['折腾']);
    expect(entry.images).toHaveLength(1);
    expect(entry.images[0]?.displayWidth).toBe(400);
  });

  it('Rule C (special): splits 20221216_新冠记录.md into multiple daily entries', () => {
    const sample = `---
date: 2022-12-16
---
# 新冠记录

* 时段：2022.12.15 - 2022.12.20，居家康复记录
* **20221215**
\t* 下午开始喉咙发痒，低烧 37.5
* **20221216**
\t* 高烧 38.8，测抗原两道杠 ![test.jpg](https://example.com/pic/ag.jpg)
* **20221220**
\t* 基本转阴，体力恢复
`;
    const res = parseObsidianFile('2022/20221216_新冠记录.md', '2022/20221216_新冠记录.md', sample);
    expect(res.rule).toBe('covid');
    expect(res.entries).toHaveLength(3);
    expect(res.entries[0]?.entryDate).toBe('2022-12-15');
    expect(res.entries[0]?.title).toBe('新冠记录');
    expect(res.entries[0]?.contentMd).toContain('时段：2022.12.15');
    expect(res.entries[0]?.tags).toContain('健康');
    expect(res.entries[1]?.entryDate).toBe('2022-12-16');
    expect(res.entries[1]?.images).toHaveLength(1);
    expect(res.entries[2]?.entryDate).toBe('2022-12-20');
  });

  it('Rule D: filters out 2026/09 empty template files', () => {
    const emptyTemplate = `---
date: 2026-09-14
---
2026-09-14 #date/2026 #date/0914

## 今日任务
- [ ] 

## 杂记
* 
`;
    const res = parseObsidianFile('2026/09/20260905.md', '2026/09/20260905.md', emptyTemplate);
    expect(res.rule).toBe('skipped');
    expect(res.skipReason).toBe('empty_template');
    expect(res.entries).toHaveLength(0);
  });

  it('runs end-to-end idempotent live import and resolves internal block references', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sandox-import-test-'));
    const srcDir = path.join(tmp, 'src');
    const dataDir = path.join(tmp, 'data');
    fs.mkdirSync(path.join(srcDir, '2024'), { recursive: true });
    fs.mkdirSync(path.join(srcDir, '2026', '09'), { recursive: true });

    fs.writeFileSync(
      path.join(srcDir, '2024', '202401_日记.md'),
      `* 2024.01.01 #date/2024 #date/0101 ^dab1e1\n\t* 新年快乐 #log/纪念\n* 2024.01.02 #date/2024 #date/0102\n\t* 回看昨天 [[202401_日记#^dab1e1|新年]] #log/日常\n`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(srcDir, '2026', '09', '20260905.md'),
      `---\ndate: 2026-09-14\n---\n2026-09-14 #date/2026 #date/0914\n`,
      'utf8'
    );

    try {
      const dryReport = await runImport({
        sourceDir: srcDir,
        dataDir,
        concurrency: 4,
        retries: 1,
        geocode: false,
        geocoder: 'nominatim',
        dryRun: true,
        skipMediaDownload: true,
      });
      expect(dryReport.filesScanned).toBe(2);
      expect(dryReport.filesByRule.monthly).toBe(1);
      expect(dryReport.filesByRule.skipped).toBe(1);
      expect(dryReport.totalEntries).toBe(2);

      const firstRun = await runImport({
        sourceDir: srcDir,
        dataDir,
        concurrency: 4,
        retries: 1,
        geocode: false,
        geocoder: 'nominatim',
        dryRun: false,
        skipMediaDownload: true,
      });
      expect(firstRun.entriesInserted).toBe(2);
      expect(firstRun.blockReferencesResolved).toBe(1);

      // Re-run should be completely idempotent (0 inserted, 2 updated)
      const secondRun = await runImport({
        sourceDir: srcDir,
        dataDir,
        concurrency: 4,
        retries: 1,
        geocode: false,
        geocoder: 'nominatim',
        dryRun: false,
        skipMediaDownload: true,
      });
      expect(secondRun.entriesInserted).toBe(0);
      expect(secondRun.entriesUpdated).toBe(2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
