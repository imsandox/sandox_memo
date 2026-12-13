import { describe, expect, it } from 'vitest';
import {
  countWords,
  extractCityFromLocation,
  gcj02ToWgs84,
  markdownToPlainText,
  wgs84ToGcj02,
} from './index.js';

describe('coords WGS-84 <-> GCJ-02', () => {
  it('roundtrips sample coordinates within 1e-6 degrees', () => {
    const wgs = { lat: 30.0000, lng: 104.0000 };
    const gcj = wgs84ToGcj02(wgs.lat, wgs.lng);
    expect(gcj.lat).not.toBeCloseTo(wgs.lat, 4);
    expect(gcj.lng).not.toBeCloseTo(wgs.lng, 4);

    const back = gcj02ToWgs84(gcj.lat, gcj.lng);
    expect(back.lat).toBeCloseTo(wgs.lat, 6);
    expect(back.lng).toBeCloseTo(wgs.lng, 6);
  });

  it('does not offset coordinates outside China', () => {
    const tokyo = { lat: 35.6762, lng: 139.6503 };
    const gcj = wgs84ToGcj02(tokyo.lat, tokyo.lng);
    expect(gcj).toEqual(tokyo);
  });
});

describe('text utilities', () => {
  it('extracts normalized Chinese city names from DayOne strings', () => {
    expect(extractCityFromLocation('示例路 1号, 示例市, 示例省, 中国')).toEqual({
      city: '示例市',
      province: '示例省',
      country: '中国',
    });
    expect(extractCityFromLocation('国示例省示例市某区')).toEqual({
      city: '示例市',
      province: '示例省',
      country: '中国',
    });
    expect(extractCityFromLocation('泉州洛伽寺').city).toBe('泉州市');
  });

  it('strips markdown and wikilinks cleanly for FTS', () => {
    const md = '* **今天**去了 [[示例公园|示例公园]]，拍了照 ![img|600](https://example.com/a.jpg)';
    expect(markdownToPlainText(md)).toBe('今天去了 示例公园，拍了照');
  });

  it('counts CJK chars and English words properly', () => {
    expect(countWords('今天学了 React 19 和 SQLite')).toBe(8);
  });
});
