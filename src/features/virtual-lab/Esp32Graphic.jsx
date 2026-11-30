import React from 'react'

/**
 * Realistic isometric SVG illustration of an ESP32-WROOM microcontroller module
 * with radiating green Wi-Fi waves, exactly matching the reference design.
 */
export default function Esp32Graphic({ size = 95 }) {
  return (
    <div style={{ position: 'relative', width: size, height: size * 0.75, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg
        viewBox="0 0 160 120"
        width={size}
        height={size * 0.75}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        style={{ filter: 'drop-shadow(0px 8px 12px rgba(0,0,0,0.18))' }}
      >
        <defs>
          {/* PCB Surface Gradient */}
          <linearGradient id="pcbGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1E4D2B" />
            <stop offset="50%" stopColor="#163820" />
            <stop offset="100%" stopColor="#0F2615" />
          </linearGradient>

          {/* Gold Pin Gradient */}
          <linearGradient id="goldPin" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#CA8A04" />
          </linearGradient>

          {/* Metal RF Shield Gradient */}
          <linearGradient id="shieldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#374151" />
            <stop offset="40%" stopColor="#1F2937" />
            <stop offset="100%" stopColor="#111827" />
          </linearGradient>

          {/* Copper Trace Glow */}
          <linearGradient id="copper" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#D97706" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
        </defs>

        {/* --- Isometric Base PCB --- */}
        {/* Shadow base */}
        <polygon points="18,52 95,14 148,46 72,86" fill="rgba(0,0,0,0.25)" transform="translate(0, 5)" />

        {/* Bottom thickness layer */}
        <polygon points="18,54 72,88 148,48 148,45 72,85 18,51" fill="#0A180E" />

        {/* Main Green PCB Face */}
        <polygon points="18,51 95,13 148,45 72,85" fill="url(#pcbGrad)" stroke="#22543D" strokeWidth="1" />

        {/* Golden Castellated Edge Pins (Left Front Edge) */}
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const x = 24 + i * 5.8
          const y = 55 + i * 3.7
          return (
            <g key={`pin-left-${i}`}>
              <polygon points={`${x},${y} ${x + 3.2},${y + 2} ${x + 2.5},${y + 4.2} ${x - 0.7},${y + 2.2}`} fill="url(#goldPin)" />
              <circle cx={x + 1.2} cy={y + 1} r="0.9" fill="#713F12" />
            </g>
          )
        })}

        {/* Golden Castellated Edge Pins (Right Front Edge) */}
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
          const x = 78 + i * 8.6
          const y = 81 - i * 4.4
          return (
            <g key={`pin-right-${i}`}>
              <polygon points={`${x},${y} ${x + 3.4},${y - 1.8} ${x + 4.2},${y + 0.3} ${x + 0.8},${y + 2.1}`} fill="url(#goldPin)" />
              <circle cx={x + 2} cy={y} r="0.9" fill="#713F12" />
            </g>
          )
        })}

        {/* Gold Corner Mounting Holes */}
        <ellipse cx="28" cy="50" rx="2.5" ry="1.6" fill="#713F12" stroke="#EAB308" strokeWidth="1" />
        <ellipse cx="94" cy="18" rx="2.5" ry="1.6" fill="#713F12" stroke="#EAB308" strokeWidth="1" />
        <ellipse cx="140" cy="46" rx="2.5" ry="1.6" fill="#713F12" stroke="#EAB308" strokeWidth="1" />
        <ellipse cx="70" cy="78" rx="2.5" ry="1.6" fill="#713F12" stroke="#EAB308" strokeWidth="1" />

        {/* --- Antenna Area (Top-Left) --- */}
        <polygon points="26,45 52,32 64,39 38,52" fill="#14331C" />
        {/* Serpentine Inverted-F PCB Antenna Traces */}
        <path d="M 32,46 L 48,38 L 46,37 L 34,43 L 36,42 L 48,36 L 46,35 L 38,39" stroke="#EAB308" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />

        {/* --- Central Metal RF Shield / ESP32 Chip --- */}
        {/* Shield Thickness */}
        <polygon points="52,56 102,31 128,47 78,72" fill="#0F172A" transform="translate(0, 3)" />
        {/* Shield Top Plate */}
        <polygon points="52,56 102,31 128,47 78,72" fill="url(#shieldGrad)" stroke="#475569" strokeWidth="1.2" />
        {/* Shield Highlight Rim */}
        <polyline points="52,56 102,31 128,47" stroke="rgba(255,255,255,0.3)" strokeWidth="1" />

        {/* ESP32 Text on Shield (Rotated isometric perspective) */}
        <g transform="translate(88, 51) rotate(-22) skewX(25) scale(1, 0.75)">
          <text
            x="0"
            y="0"
            fill="#E2E8F0"
            fontSize="10.5"
            fontWeight="bold"
            fontFamily="Arial, sans-serif"
            textAnchor="middle"
            letterSpacing="0.8"
            style={{ textShadow: '0 1px 2px rgba(0,0,0,0.8)' }}
          >
            ESP32
          </text>
          <text
            x="0"
            y="7.5"
            fill="#94A3B8"
            fontSize="4.2"
            fontFamily="Arial, sans-serif"
            textAnchor="middle"
            letterSpacing="0.5"
          >
            WROOM-32D
          </text>
        </g>

        {/* Surface Mount Components (Capacitors & Resistors) */}
        <polygon points="46,58 50,56 52,57 48,59" fill="#94A3B8" stroke="#334155" strokeWidth="0.5" />
        <polygon points="43,60 47,58 49,59 45,61" fill="#78350F" stroke="#B45309" strokeWidth="0.5" />
        <polygon points="76,75 80,73 82,74 78,76" fill="#94A3B8" stroke="#334155" strokeWidth="0.5" />

        {/* Red Power LED Indicator */}
        <ellipse cx="56" cy="62" rx="1.6" ry="1" fill="#EF4444" />
        <ellipse cx="56" cy="62" rx="2.5" ry="1.6" fill="rgba(239,68,68,0.4)" />

        {/* --- Radiating Green Wi-Fi Signal Waves (Right Side) --- */}
        <g transform="translate(138, 28)">
          {/* Inner wave */}
          <path d="M 4,14 A 10,10 0 0 1 12,6" stroke="#22C55E" strokeWidth="2.2" strokeLinecap="round" />
          {/* Middle wave */}
          <path d="M 8,18 A 16,16 0 0 1 20,6" stroke="#22C55E" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
          {/* Outer wave */}
          <path d="M 12,22 A 22,22 0 0 1 28,6" stroke="#22C55E" strokeWidth="2.2" strokeLinecap="round" opacity="0.65" />
        </g>
      </svg>
    </div>
  )
}
