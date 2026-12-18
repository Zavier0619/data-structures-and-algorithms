# data-structures-and-algorithms

## Tower of Hanoi — The 20-Minute Challenge

A responsive, offline-capable browser application for the Data Structures & Algorithms assignment. It demonstrates the Stack ADT (LIFO), recursive problem solving, the minimum-move formula, and a continuous 20-minute challenge.

## Run the application

**Option 1 — npm (recommended)**

Requires Node.js 18+.

```bash
npm run dev
```

Then open `http://localhost:5173` in a browser. The dev server is zero-dependency (no `npm install` needed). Set `PORT` to use a different port:

```powershell
$env:PORT=8000; npm run dev
```

**Option 2 — open directly**

Open `index.html` in Chrome, Edge, Firefox, or Safari. Select 3, 4, or 5 disks if desired, then click **Start Challenge**. The global 20:00 countdown starts at that moment.

**Option 3 — Python static server**

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in a browser.

No package installation, backend, database, or external API is required. The normal app uses a 20-minute timer. The optional `?testTimer=20000` query parameter is a QA/demo-only accelerated timer: it compresses the displayed 20-minute countdown into 20 real seconds, so the 5-minute warning, 1-minute warning, and timeout can be demonstrated quickly. Remove the parameter for the assessed normal 20-minute run.

## Main features

- Three pegs: A (Source), B (Spare), and C (Target).
- 3-, 4-, and 5-disk modes, with minimum move counts of 7, 15, and 31.
- Explicit `DiskStack` implementation with `push`, `pop`, `peek`, and `isEmpty`.
- Click-to-select interaction, LIFO and disk-size validation, clear rejection messages, and invalid-move logging.
- Valid-move counter, minimum-move comparison, Hint, Undo, Restart, and move history.
- A global 20-minute countdown with 5-minute and 1-minute visual warnings and a final summary modal.
- Timer remains active during hints, undo, restart, difficulty changes, and learning playback.
- Separate learning board with Previous, Next, Autoplay, and Pause controls.
- Recursive optimal solver and shortest-route BFS hints from the current board state.
- Responsive desktop and mobile layout.

## Project structure

```text
index.html                 Main application markup
styles.css                 Responsive interface styling
app.js                     Stack ADT, game controller, timer, and recursive algorithms
scripts/dev.mjs            Zero-dependency local dev server used by `npm run dev`
package.json               npm scripts (`dev`, `start`)
assets/app-desktop.png     Desktop UI screenshot
assets/app-mobile.png      Mobile UI screenshot
tests/qa_test.py           Browser regression test script
tests/qa_results.json      Recorded test results
tests/qa_console.txt       Human-readable QA run output
submission_documents/      Technical report and presentation script (DOCX/PDF)
```

## QA / regression tests

The supplied regression script uses Python Playwright and Chromium. Run it from any directory with:

```bash
python tests/qa_test.py
```

The recorded run completed **20 checks with 20 PASS results**, including the five assignment test cases, timer alerts and timeout, 3/4/5-disk optimal completion, and a 390-pixel mobile viewport with no horizontal overflow.

## Publishing as a live website

The project is a static website and is ready for GitHub Pages, Netlify, or another static host. To publish through GitHub Pages:

1. Create a GitHub repository and upload `index.html`, `styles.css`, and `app.js` to the repository root.
2. Open **Settings → Pages**.
3. Select **Deploy from a branch**, choose the `main` branch and `/ (root)`, then save.
4. Wait for GitHub Pages to provide the public URL, and open that URL to verify the app before submitting it.

The source is complete, but a public URL must be created under the student's hosting account. Do not claim that a public deployment exists until the URL has been generated and tested.
