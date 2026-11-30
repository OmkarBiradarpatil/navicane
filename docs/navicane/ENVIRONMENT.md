# Development Environment & Dependency Verification

## Verified Host Environment

- **Node.js:** `v24.13.0`
- **npm:** `11.6.2`
- **Git:** `2.49.0.windows.1`
- **VS Code:** `1.132.0`
- **OS:** Windows (`D:\Desktop\PROJECTS\Navicane\OpenSOS`, 39.75 GB free on `D:`)

## Reproducible Dependency Installation

Root frontend dependencies were installed using the existing `package-lock.json`:

```bash
npm ci
```

- Result: `added 66 packages, and audited 67 packages in 24s`
- Audit warnings: `7 vulnerabilities (2 moderate, 5 high)` in dev/transitive tooling (`npm audit`).
- `relay/` has no external dependencies (`node >= 18` built-ins only).

## Verified Commands

- `npm run dev` — Starts Vite dev server on `http://localhost:5173` (`host: 0.0.0.0`, `port: 5173`).
- `npm run build` — Compiles production bundle into `dist/` (`1590 modules transformed`, built in `4.87s`, 0 errors).
