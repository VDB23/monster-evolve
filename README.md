# Monster Evolve.io — online server

No packages to install. Needs only Node.js 18 or newer.

## Run it on your own computer (to test)
    node server.js
Open http://localhost:8080 in two browser windows and press PLAY ONLINE in both. You'll be in the same room.

## Put it online (Render)
1. Create a GitHub repository and upload these 5 files: server.js, shared.js, index.html, package.json, README.md.
2. On render.com: New → Web Service → connect that repository.
   - Runtime: Node · Build command: (leave empty) · Start command: `node server.js`
   - Health check path: `/health`
3. When it's live, you get an address like `https://monster-evolve.onrender.com`.
   Open `https://monster-evolve.onrender.com/health` — you should see `{"ok":true,...}`.

## Connect the CrazyGames build to your server
In index.html (the copy you upload to CrazyGames), set:

    window.MEVO_SERVER = "wss://monster-evolve.onrender.com/ws";

(use your own address, starting with wss:// and ending with /ws), then zip index.html + shared.js and upload.

## Good to know
- Rooms hold 16 real players; bots fill each room up to 30 monsters, so a room never feels empty.
- If the server can't be reached within 6 seconds, the game switches to "vs bots" automatically.
- Friends can join the same room with the Invite button (on CrazyGames it uses their own invite button).
- Render's free plan puts the server to sleep after 15 minutes with no players; the first player after that
  waits for it to wake up (they'll get bots meanwhile). The paid Starter plan keeps it always on.
- `/health` shows how many rooms and players are live.
