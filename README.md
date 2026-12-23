# HeartLink

- `web/` static front end, deployed on Vercel (Root Directory: `web`)
- `api/` Express API, deployed on Render (`render.yaml`)

## Run locally (Node 22 or newer)
    cd api && npm ci && npm run dev          # http://localhost:4000/health
    python3 -m http.server 3000 --directory web   # from the project root

## Apply an update
    cd ~/Documents/Devs/heartlink
    unzip -o ~/Downloads/heartlink-VN.zip -d .
    git add -A && git commit -m "VN" && git push
