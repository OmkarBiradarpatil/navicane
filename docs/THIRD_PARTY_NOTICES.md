# Third-Party Notices and Attribution

Navicane is built upon the open-source emergency alert foundation originally created by the OpenSOS contributors.

## Inherited Codebase

| Component | Source | License | Copyright |
|---|---|---|---|
| Core React PWA, SOS workflow, device transport scaffolding, and reference WebSocket relay | OpenSOS (`https://github.com/TinyAnts/OpenSOS.git`) | MIT License | Copyright (c) 2026 OpenSOS contributors |

All reused source files remain licensed under the MIT License (see [LICENSE](../LICENSE)).

## Runtime & Development Dependencies

| Package | Version | Purpose |
|---|---|---|
| `react` | `^18.3.1` | Component UI library |
| `react-dom` | `^18.3.1` | DOM renderer |
| `lucide-react` | `^0.454.0` | Icon set |
| `vite` | `^5.4.11` | Build tool and dev server (`devDependency`) |
| `@vitejs/plugin-react` | `^4.3.4` | React Fast Refresh / JSX transform (`devDependency`) |
| `playwright` | `^1.48.2` | Browser verification & screenshot automation (`devDependency`) |

## Backend Relay (`relay/`)

- Dependency-free Node.js (`>=18`) server using built-in `node:http`, `node:crypto`, and global `fetch`.
- Optional transactional email delivery via the Resend REST API (`https://api.resend.com/emails`).
