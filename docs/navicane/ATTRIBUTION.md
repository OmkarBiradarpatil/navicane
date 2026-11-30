# Third-Party License and Attribution Records

Navicane is built on the technical foundation of **OpenSOS** by TinyAnts.

## Upstream Project Attribution

- **Original Project:** OpenSOS (`https://github.com/TinyAnts/OpenSOS.git`)
- **License:** MIT License (preserved in [LICENSE](../../LICENSE))
- **Copyright:** Copyright (c) 2026 OpenSOS contributors

All reused OpenSOS source files, UI components, device transport scaffolding, and reference relay code remain subject to the MIT License terms in `LICENSE`.

## Frontend & Tooling Dependencies

| Package | Version | Role |
|---|---|---|
| `react` | `^18.3.1` | UI rendering library |
| `react-dom` | `^18.3.1` | DOM bindings for React |
| `lucide-react` | `^0.454.0` | Iconography |
| `vite` | `^5.4.11` | Dev server and bundler (devDependency) |
| `@vitejs/plugin-react` | `^4.3.4` | React Fast Refresh / JSX transform (devDependency) |
| `playwright` | `^1.48.2` | Headless browser verification / screenshot scripts (devDependency) |

## Backend Relay (`relay/`)

- Dependency-free Node.js (`>=18`) server using built-in `node:http`, `node:crypto`, and global `fetch`.
- Optional email delivery integrates with the Resend HTTP API (`https://api.resend.com/emails`).
