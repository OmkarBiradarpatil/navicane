import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MapPin, Plus, Minus, Crosshair, Maximize2, ExternalLink, AlertTriangle } from 'lucide-react'
import { DEFAULT_MAP_STYLE, MAP_ATTRIBUTION, isSimulatedSource, isValidCoord, osmExternalUrl } from './mapConfig.js'

/**
 * Reusable MapLibre GL JS + OpenFreeMap component for NAVICANE.
 * - Never fabricates coordinates or defaults to Bengaluru when empty.
 * - Updates GeoJSON sources in-place without recreating the map.
 * - Gracefully falls back to coordinate details + OSM external link if WebGL/tiles fail.
 */
export default function NavicaneMap({
  locations = [],
  height = 280,
  mode = 'sos', // 'sos' | 'history' | 'virtual_lab'
  styleUrl = DEFAULT_MAP_STYLE,
  showTrail = true,
  onSelectLocation,
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const [mapReady, setMapReady] = useState(false)
  const [mapError, setMapError] = useState('')
  const [selectedLoc, setSelectedLoc] = useState(null)

  const validPoints = useMemo(() => {
    return (locations || [])
      .filter((loc) => isValidCoord(loc.latitude, loc.longitude))
      .map((loc, idx) => ({
        ...loc,
        latitude: Number(loc.latitude),
        longitude: Number(loc.longitude),
        _idx: idx,
        _simulated: isSimulatedSource(loc.source),
      }))
  }, [locations])

  const latest = validPoints[0] || null

  // Build GeoJSON FeatureCollections
  const { pointsGeoJson, trailGeoJson } = useMemo(() => {
    // Chronological order for trail (oldest -> newest)
    const chrono = [...validPoints].reverse()
    const pointFeatures = chrono.map((p, i) => {
      const isLatest = i === chrono.length - 1
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] },
        properties: {
          id: p.id || `pt-${i}`,
          isLatest,
          isStart: i === 0 && chrono.length > 1,
          freshness: p.freshness || 'FRESH',
          simulated: p._simulated,
          source: p.source || 'unknown',
          captured_at: p.captured_at || '',
          accuracy_meters: p.accuracy_meters ?? null,
        },
      }
    })

    const trailFeatures =
      showTrail && chrono.length >= 2
        ? [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: chrono.map((p) => [p.longitude, p.latitude]),
              },
              properties: { simulated: Boolean(latest?._simulated) },
            },
          ]
        : []

    return {
      pointsGeoJson: { type: 'FeatureCollection', features: pointFeatures },
      trailGeoJson: { type: 'FeatureCollection', features: trailFeatures },
    }
  }, [validPoints, showTrail, latest])

  // Initialize MapLibre instance once when valid coordinates exist
  useEffect(() => {
    if (!containerRef.current || !latest) return
    if (mapRef.current) return

    let map
    let resizeObserver
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: styleUrl,
        center: [latest.longitude, latest.latitude],
        zoom: 15,
        attributionControl: false,
      })
      mapRef.current = map

      map.on('load', () => {
        if (!mapRef.current) return

        map.addSource('navicane-trail', { type: 'geojson', data: trailGeoJson })
        map.addSource('navicane-points', { type: 'geojson', data: pointsGeoJson })

        map.addLayer({
          id: 'navicane-trail-line',
          type: 'line',
          source: 'navicane-trail',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['case', ['get', 'simulated'], '#7C3AED', '#EA580C'],
            'line-width': 3.5,
            'line-opacity': 0.85,
            'line-dasharray': [2, 1.5],
          },
        })

        // Historical trail points
        map.addLayer({
          id: 'navicane-history-dots',
          type: 'circle',
          source: 'navicane-points',
          filter: ['!', ['get', 'isLatest']],
          paint: {
            'circle-radius': 5,
            'circle-color': ['case', ['get', 'isStart'], '#10B981', '#64748B'],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#FFFFFF',
          },
        })

        // Latest / Active marker halo
        map.addLayer({
          id: 'navicane-latest-halo',
          type: 'circle',
          source: 'navicane-points',
          filter: ['get', 'isLatest'],
          paint: {
            'circle-radius': 16,
            'circle-color': [
              'case',
              ['get', 'simulated'],
              'rgba(124, 58, 237, 0.25)',
              ['==', ['get', 'freshness'], 'STALE'],
              'rgba(245, 158, 11, 0.28)',
              'rgba(239, 68, 68, 0.28)',
            ],
          },
        })

        // Latest / Active marker core
        map.addLayer({
          id: 'navicane-latest-core',
          type: 'circle',
          source: 'navicane-points',
          filter: ['get', 'isLatest'],
          paint: {
            'circle-radius': 8.5,
            'circle-color': [
              'case',
              ['get', 'simulated'],
              '#7C3AED',
              ['==', ['get', 'freshness'], 'STALE'],
              '#D97706',
              '#DC2626',
            ],
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#FFFFFF',
          },
        })

        map.on('click', 'navicane-latest-core', (e) => {
          const props = e.features?.[0]?.properties
          if (props) {
            setSelectedLoc(props)
            if (onSelectLocation) onSelectLocation(props)
          }
        })

        setMapReady(true)
        setMapError('')
      })

      map.on('error', (e) => {
        if (!mapReady && e?.error) {
          setMapError('Map tiles unavailable. Showing verified coordinates & OpenStreetMap link.')
        }
      })

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (mapRef.current) mapRef.current.resize()
        })
        resizeObserver.observe(containerRef.current)
      }
    } catch (err) {
      setMapError(err?.message || 'Interactive WebGL map unavailable in this browser.')
    }

    return () => {
      if (resizeObserver) resizeObserver.disconnect()
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
      }
      setMapReady(false)
    }
  }, [Boolean(latest), styleUrl]) // eslint-disable-line react-hooks/exhaustive-deps

  // Update GeoJSON sources in-place when locations change
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const trailSrc = map.getSource('navicane-trail')
    const ptsSrc = map.getSource('navicane-points')
    if (trailSrc) trailSrc.setData(trailGeoJson)
    if (ptsSrc) ptsSrc.setData(pointsGeoJson)
    if (latest) {
      map.easeTo({ center: [latest.longitude, latest.latitude], duration: 450 })
    }
  }, [mapReady, trailGeoJson, pointsGeoJson, latest])

  function handleZoomIn() {
    if (mapRef.current) mapRef.current.zoomIn()
  }

  function handleZoomOut() {
    if (mapRef.current) mapRef.current.zoomOut()
  }

  function handleRecenter() {
    if (mapRef.current && latest) {
      mapRef.current.flyTo({ center: [latest.longitude, latest.latitude], zoom: 15.5 })
    }
  }

  function handleFitAll() {
    if (!mapRef.current || validPoints.length === 0) return
    if (validPoints.length === 1) {
      handleRecenter()
      return
    }
    const bounds = new maplibregl.LngLatBounds()
    validPoints.forEach((p) => bounds.extend([p.longitude, p.latitude]))
    mapRef.current.fitBounds(bounds, { padding: 40, maxZoom: 16 })
  }

  if (!latest) {
    return (
      <div
        className="card"
        style={{
          minHeight: 160,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <MapPin size={24} color="var(--muted)" />
        <div style={{ fontWeight: 700, fontSize: 14 }}>Location unavailable</div>
        <div className="muted" style={{ fontSize: 12.5 }}>
          No valid GPS coordinates have been recorded for this session yet.
        </div>
      </div>
    )
  }

  const extUrl = osmExternalUrl(latest.latitude, latest.longitude)

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
      {/* Top Status Strip */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 12px',
          borderBottom: '1px solid var(--border, rgba(255,255,255,0.1))',
          fontSize: 12,
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
          <MapPin size={14} color={latest._simulated ? '#7C3AED' : '#DC2626'} />
          <span>
            {latest._simulated
              ? 'SIMULATED LOCATION'
              : latest.freshness === 'STALE'
              ? 'STALE LOCATION'
              : mode === 'history'
              ? 'SESSION TRAIL'
              : 'LIVE EMERGENCY LOCATION'}
          </span>
        </div>
        <span className="muted">
          {latest.latitude.toFixed(5)}, {latest.longitude.toFixed(5)}
          {latest.accuracy_meters != null ? ` (±${Math.round(latest.accuracy_meters)}m)` : ''}
        </span>
      </div>

      {/* Map Canvas or Graceful Fallback */}
      {mapError ? (
        <div style={{ padding: 16, textAlign: 'center' }}>
          <AlertTriangle size={22} color="#D97706" style={{ marginBottom: 6 }} />
          <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 4 }}>{mapError}</div>
          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            Coordinates: {latest.latitude.toFixed(6)}, {latest.longitude.toFixed(6)}
          </div>
          {extUrl && (
            <a href={extUrl} target="_blank" rel="noreferrer" className="btn btn-secondary" style={{ display: 'inline-flex', width: 'auto' }}>
              <ExternalLink size={14} /> Open in OpenStreetMap
            </a>
          )}
          <div className="muted" style={{ fontSize: 10, marginTop: 8 }}>{MAP_ATTRIBUTION}</div>
        </div>
      ) : (
        <div style={{ position: 'relative', width: '100%', height }}>
          <div ref={containerRef} style={{ width: '100%', height: '100%' }} aria-label="NAVICANE Interactive Emergency Map" />

          {!mapReady && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(15, 23, 42, 0.35)',
                color: '#fff',
                fontSize: 13,
                gap: 8,
              }}
            >
              <span className="spinner" /> Loading OpenFreeMap…
            </div>
          )}

          {/* Accessible Floating Map Controls */}
          <div
            style={{
              position: 'absolute',
              top: 10,
              right: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              zIndex: 5,
            }}
          >
            <button type="button" className="icon-btn" onClick={handleZoomIn} aria-label="Zoom in" style={{ background: 'rgba(15,23,42,0.85)', color: '#fff', width: 32, height: 32 }}>
              <Plus size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={handleZoomOut} aria-label="Zoom out" style={{ background: 'rgba(15,23,42,0.85)', color: '#fff', width: 32, height: 32 }}>
              <Minus size={16} />
            </button>
            <button type="button" className="icon-btn" onClick={handleRecenter} aria-label="Recenter to latest location" style={{ background: 'rgba(15,23,42,0.85)', color: '#fff', width: 32, height: 32 }}>
              <Crosshair size={16} />
            </button>
            {validPoints.length > 1 && (
              <button type="button" className="icon-btn" onClick={handleFitAll} aria-label="Fit all trail points" style={{ background: 'rgba(15,23,42,0.85)', color: '#fff', width: 32, height: 32 }}>
                <Maximize2 size={15} />
              </button>
            )}
          </div>

          {/* Always-visible OSM & OpenFreeMap Attribution */}
          <div
            style={{
              position: 'absolute',
              bottom: 4,
              right: 6,
              background: 'rgba(255, 255, 255, 0.85)',
              color: '#0F172A',
              fontSize: 10,
              padding: '2px 6px',
              borderRadius: 4,
              zIndex: 5,
              pointerEvents: 'auto',
            }}
          >
            {MAP_ATTRIBUTION}
          </div>
        </div>
      )}

      {/* Compact Legend & External OSM Link */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 12px',
          fontSize: 11.5,
          gap: 8,
          flexWrap: 'wrap',
          borderTop: '1px solid var(--border, rgba(255,255,255,0.1))',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: latest._simulated ? '#7C3AED' : latest.freshness === 'STALE' ? '#D97706' : '#DC2626', display: 'inline-block' }} />
            {latest._simulated ? 'Simulated' : latest.freshness === 'STALE' ? 'Stale' : 'Active'}
          </span>
          {validPoints.length > 1 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#64748B', display: 'inline-block' }} />
              Trail ({validPoints.length} pts)
            </span>
          )}
          {selectedLoc?.captured_at && (
            <span className="muted">Captured: {new Date(selectedLoc.captured_at).toLocaleTimeString()}</span>
          )}
        </div>
        {extUrl && (
          <a href={extUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600, color: 'var(--primary, #3B82F6)' }}>
            Open in OSM <ExternalLink size={12} />
          </a>
        )}
      </div>
    </div>
  )
}
