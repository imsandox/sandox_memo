/**
 * Coordinate transformation utilities between WGS-84 (database standard)
 * and GCJ-02 (used by China domestic map providers such as AMap / Gaode).
 */

const PI = Math.PI;
const A = 6378245.0; // Krasovsky 1940 semi-major axis
const EE = 0.00669342162296594323; // Eccentricity squared

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Rough bounding check for Mainland China (outside this box no GCJ-02 offset is applied).
 */
export function isOutOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

function delta(lat: number, lng: number): LatLng {
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: dLat, lng: dLng };
}

/**
 * Convert WGS-84 coordinates to GCJ-02 (for displaying on AMap / Gaode tiles).
 */
export function wgs84ToGcj02(lat: number, lng: number): LatLng {
  if (isOutOfChina(lat, lng)) {
    return { lat, lng };
  }
  const d = delta(lat, lng);
  return {
    lat: lat + d.lat,
    lng: lng + d.lng,
  };
}

/**
 * Convert GCJ-02 coordinates to WGS-84 (iterative precision ~1e-7 deg / < 2 cm).
 */
export function gcj02ToWgs84(lat: number, lng: number): LatLng {
  if (isOutOfChina(lat, lng)) {
    return { lat, lng };
  }
  let wgsLat = lat;
  let wgsLng = lng;
  for (let i = 0; i < 6; i++) {
    const gcj = wgs84ToGcj02(wgsLat, wgsLng);
    const dLat = gcj.lat - lat;
    const dLng = gcj.lng - lng;
    wgsLat -= dLat;
    wgsLng -= dLng;
    if (Math.abs(dLat) < 1e-8 && Math.abs(dLng) < 1e-8) {
      break;
    }
  }
  return { lat: wgsLat, lng: wgsLng };
}
