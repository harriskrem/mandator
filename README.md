# mandator

A privacy-centric file transfer web application using the WebRTC protocol (**WIP**). 

## Project Setup

```sh
npm install
```

### Compile and Hot-Reload for Development

```sh
npm run dev
```

### Type-Check, Compile and Minify for Production

```sh
npm run build
```

## Environment Variables

Create `.env` from `.env.example` and set:

- `VITE_SIGNAL_SERVER_URL`: public URL of the signal server (for example `https://backend.mandator.xyz`)
- `VITE_SHARE_BASE_URL`: public URL of the frontend (for example `https://mandator.xyz`)
- `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`: TURN credentials (optional, but recommended for NAT traversal)

## Health Checks in Coolify

The production image serves `GET /healthz` from nginx, returning `200` with
`{"status":"ok"}`. It is an exact-match `location` in `nginx.conf`, so it takes
precedence over the SPA fallback - which otherwise answers `200` with `index.html`
for *every* path, making a check against `/` close to meaningless.

Configure under **Configuration -> Healthcheck** (leave the Dockerfile without a
`HEALTHCHECK` instruction - Coolify uses that instead of the dashboard settings if
present, silently making these fields inert):

| Field | Value |
|---|---|
| Type | HTTP |
| Method / Scheme | GET / http |
| Host | `127.0.0.1` |
| Port | `80` |
| Path | `/healthz` |
| Interval / Timeout | 10s / 5s |
| Retries / Start period | 3 / 10s |

**Use `127.0.0.1`, not `localhost`.** Inside the container `localhost` resolves to
`::1` first while nginx binds IPv4 `0.0.0.0`, so a BusyBox `wget` probe against
`localhost` is refused.

This check deliberately does **not** probe the signal server. If it did, a backend
outage would mark the frontend unhealthy, Traefik would drop it from routing, and a
degraded-but-usable site would become a hard 404.
