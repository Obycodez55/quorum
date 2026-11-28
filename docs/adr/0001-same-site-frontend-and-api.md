# Frontend and API share one registrable domain

The admin session is a JWT in an httpOnly cookie with `SameSite=Strict`. Browsers decide SameSite by site (the registrable domain), so the cookie is only sent when the frontend and the API share one, for example `app.<domain>` and `api.<domain>`. We require that deployment instead of switching to `SameSite=None`. Strict cookies also act as our CSRF defence, while `None` would need CSRF tokens and still fails where browsers block third-party cookies (Safari and Firefox by default). CORS stays as a separate allow-list of exact origins, with credentials.

## Consequences

- Phase 5's hosting choice must put both apps under one domain. Split default domains such as `*.vercel.app` with `*.onrender.com` will not work.
- Local dev works as is, because `localhost` on different ports is the same site.
