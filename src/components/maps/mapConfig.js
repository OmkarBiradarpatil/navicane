// Centralized MapLibre GL JS + OpenFreeMap configuration (₹0 open-source)
// Official OpenFreeMap styles: https://openfreemap.org/

export const MAP_STYLES = {
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  positron: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}

export const DEFAULT_MAP_STYLE = MAP_STYLES.liberty

export const MAP_ATTRIBUTION = '© OpenStreetMap contributors · OpenFreeMap'

export function isValidCoord(lat, lon) {
  if (lat == null || lon == null) return false
  const nLat = Number(lat)
  const nLon = Number(lon)
  if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) return false
  return nLat >= -90 && nLat <= 90 && nLon >= -180 && nLon <= 180
}

export function osmExternalUrl(lat, lon) {
  if (!isValidCoord(lat, lon)) return null
  const fLat = Number(lat).toFixed(6)
  const fLon = Number(lon).toFixed(6)
  return `https://www.openstreetmap.org/?mlat=${fLat}&mlon=${fLon}#map=16/${fLat}/${fLon}`
}

export function isSimulatedSource(source) {
  if (!source) return false
  const s = String(source).toLowerCase()
  return s.includes('sim') || s.includes('virtual')
}
