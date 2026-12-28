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
V5.4 adds `/plans` (Safe Meeting) and the public `/plans/shared/:token`.
`tests/app.test.js` lists who may use each route; add new routes there.
Locally, with no `MONGODB_URI`, data stays in memory and codes print in the terminal.
Production needs `MONGODB_URI` and `JWT_SECRET`. `INVITE_CODES` and `RESEND_API_KEY` are no longer used.

## Email (Brevo)
Until `BREVO_API_KEY` is set on Render, email is off: new members go straight in, their address is marked as not confirmed, and forgotten passwords can't be reset.
To switch it on, set `BREVO_API_KEY` and `EMAIL_FROM` (a sender verified in Brevo, such as `HeartLink <hello@example.com>`). New members then need a code, and earlier ones are asked to confirm their address on their Home page.

## Opening screen
The heart turns for 5 seconds when someone arrives, and again if they refresh the home page. Change `SECONDS` in `web/js/intro.js`.

## Safe Meeting
A member saves a plan at `/safe-meeting/` and sends the `/plan/#…` link to someone they trust, who needs no account. HeartLink sends no alerts itself.
Plans delete themselves a day after a safe return, or 30 days after the home time (`api/src/plans.js`).

## Moderators
`cd api && npm run set-role -- person@example.com moderator` (or `admin`), with `MONGODB_URI` in `api/.env`.
After the first admin, roles can be changed on the Members page.
