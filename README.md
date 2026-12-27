# HeartLink

- `web/` static front end, deployed on Vercel (Root Directory: `web`). Each page is a folder with its own `index.html`; scripts are in `web/js`, with no build step
- `api/` Express API, deployed on Render (`render.yaml`)

## Run locally (Node 22 or newer)
    cd api && npm ci && npm run dev          # http://localhost:4000/health
    python3 -m http.server 3000 --directory web   # from the project root
On localhost the site talks to the local API, otherwise to the one set in `web/js/core.js` (also listed in `web/vercel.json`).

## Apply an update
    cd ~/Documents/Devs/heartlink
    unzip -o ~/Downloads/heartlink-VN.zip -d .
    git add -A && git commit -m "VN" && git push

## Auth (V2)
`POST /auth/register`, `/auth/verify`, `/auth/login`, `/auth/password`, `GET /auth/me`, `GET /admin/audit`.
V5 adds `/auth/resend`, `/auth/forgot`, `/auth/reset`, `/auth/renew`, `/auth/sign-out-everywhere` and `/auth/delete`.
V5.1 adds `/members/:id`, `/profile/privacy`, `/profile/export`, `/mod/members` and `/admin/{alerts,members/:id/role}`.
`tests/app.test.js` lists who may use each route; add new routes there.
Locally, with no `MONGODB_URI`, data stays in memory and codes print in the terminal.
Production needs `MONGODB_URI`, `JWT_SECRET`, `RESEND_API_KEY` and `EMAIL_FROM`. `INVITE_CODES` is no longer used.

## Opening screen
The heart turns for 5 seconds when someone arrives, and again if they refresh the home page. Change `SECONDS` in `web/js/intro.js`.

## Moderators
`cd api && npm run set-role -- person@example.com moderator` (or `admin`), with `MONGODB_URI` in `api/.env`.
After the first admin, roles can be changed on the Members page.
