# The Manuscript Expedition

Live, gamified pre-test and post-test for the workshop based on *Navigating Artificial Intelligence for Medical Research*.
Participants play on their phones; the projector shows a party climbing a mountain. Every correct answer from everyone raises the group's altitude (8,000 m = 100% weighted mastery). Harder questions are worth more.

## Run it (no installs, Node 18+)
    node server.js
The terminal prints the **player link** and your **host link** (`/host?key=...`). Open the host link on the laptop connected to the projector and press F for fullscreen.

## Getting phones to connect
1. **Same Wi-Fi**: works if the venue Wi-Fi allows device-to-device traffic. Many conference networks block it (client isolation).
2. **Tunnel (most reliable)**: run `cloudflared tunnel --url http://localhost:3000` (or `ngrok http 3000`), then paste the https address into Settings > Join link. The QR updates.
3. **Hosting**: `docker build -t expedition .` and run on any VM or container host with `-p 3000:3000 -v $PWD/data:/app/data`. Set `PUBLIC_URL` if needed.

## Running the session
- Lobby: participants scan the QR, pick a codename (not their real name) and a team.
- **Round 1, Base Camp (pre-test)**: answers are NOT revealed, so the post-test stays clean. Spacebar/Enter advances.
- Between rounds the screen moves to the Summit Push lobby. Participants must reuse the same codename (same phone also works automatically).
- **Round 2, Summit Push (post-test)**: same questions, options shuffled, answers and book explanations revealed, live leaderboard on. The finale shows pre vs post altitude, gain and most-improved climbers.
- Keys: Space/Enter next, C close question, + adds 15 s, S settings, H hide controls, F fullscreen.
- Rehearse first: Settings > "+ 40 demo climbers" (excluded from exports).

## Scoring
- Game XP = 100 x weight (+ up to 50% speed bonus, optional). Weights: 1 gentle, 2 steep, 3 summit ridge (total 38).
- **Assessment score ignores speed**: weighted correct / 38. Group altitude = 8000 m x mean weighted score.

## Data for your analysis
Settings > Data, or `/export/paired.csv?key=KEY`, `/export/responses.csv?key=KEY`, `/export/state.json?key=KEY`.
paired.csv has pre/post %, gain in percentage points, Hake normalised gain, per-camp scores and a `complete_pair` flag. For significance use a Wilcoxon signed-rank test on complete pairs. State is saved to `data/` so a restart resumes.

## Editing questions
Edit `questions.json` (text, options, answer index, weight, time, explanation, book page ref). Restart the server.
The 20 questions were drafted from the book; please check content and the book's permissions with the authors / Editor-in-Chief before public use.

## Hosting from GitHub (no localhost)
GitHub Pages cannot run the live server, so keep the code on GitHub and let a free host run it:
1. Create a GitHub repo and push this folder (`git init && git add . && git commit -m "Expedition" && git branch -M main && git remote add origin <repo-url> && git push -u origin main`).
2. **Render**: render.com > New > Blueprint > pick the repo. `render.yaml` sets everything up and you get a permanent https link.
   (Alternative: a Hugging Face Docker Space, or Railway/Fly.)
3. Open `https://<your-app>.onrender.com/host?key=...`. The host key is printed in the service logs and stored in `data/hostkey.txt`; set the `HOST_KEY` environment variable to choose your own.
4. Free plans sleep when idle and may lose `data/` on restart: open the link 5 minutes before the session, and download the CSV right after each round.
