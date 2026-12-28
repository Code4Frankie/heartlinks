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
V5.5 adds `/dates` (virtual dates) and `/profile/cities`.
V5.6 adds `/calls` (video calls).
`tests/app.test.js` lists who may use each route; add new routes there.
Locally, with no `MONGODB_URI`, data stays in memory and codes print in the terminal.
Production needs `MONGODB_URI` and `JWT_SECRET`. `INVITE_CODES` and `RESEND_API_KEY` are no longer used.

## Email (Brevo)
Until `BREVO_API_KEY` is set on Render, email is off: new members go straight in, their address is marked as not confirmed, and forgotten passwords can't be reset.
To switch it on, set `BREVO_API_KEY` and `EMAIL_FROM` (a sender verified in Brevo, such as `HeartLink <hello@example.com>`). New members then need a code, and earlier ones are asked to confirm their address on their Home page.

## Menus and pages
The menus and footer are set in `tools/menus.mjs`. After a change there, or after adding a page, run `node tools/menus.mjs` from the project root. It writes them into every page and stops if a link has no page.
To add a page, copy the folder of a similar one, change its text, and add its address to the lists at the top of that file.

## Opening screen
The heart turns for 5 seconds when someone arrives, and again if they refresh the home page. Change `SECONDS` in `web/js/intro.js`.

## Virtual dates
Two connected members agree an activity and a time at `/dates/`, then meet in their chat. A change of time needs a new answer. Dates delete themselves after 30 days.
To add or change an activity, edit `ACTIVITIES` in both `api/src/dates.js` (length) and `web/js/dates.js` (name, icon and ideas).

## Video calls
Any agreed virtual date can be held on video at `/call/`, from 5 minutes before it starts until it ends. The two browsers connect with WebRTC (`web/js/call.js`); the API only introduces them (`api/src/calls.js`), and nothing is recorded.
Calls go through Cloudflare's relay (TURN), so members never see each other's internet address. They stay switched off on the live site until `TURN_KEY_ID` and `TURN_KEY_SECRET` are set on Render. To create them: Cloudflare dashboard, Realtime, TURN Server.
Locally, with no `MONGODB_URI`, calls work between two browsers on the same computer without the relay.

## Distance
Match scores compare the two profiles' cities, in steps (`STEPS` in `api/src/cities.js`). A hidden city always scores 0.
City positions are in `api/data/cities.tsv`: towns of 5,000 people or more, and every listed place in Nigeria. They come from GeoNames, CC BY 4.0, which the Privacy Notice credits.

## Safe Meeting
A member saves a plan at `/safe-meeting/` and sends the `/plan/#…` link to someone they trust, who needs no account. HeartLink sends no alerts itself.
Plans delete themselves a day after a safe return, or 30 days after the home time (`api/src/plans.js`).

## Moderators
`cd api && npm run set-role -- person@example.com moderator` (or `admin`), with `MONGODB_URI` in `api/.env`.
After the first admin, roles can be changed on the Members page.
