Jamiat Guest House — Packaging for Windows (.exe)

Build requirements:
- Node.js (LTS 20.x recommended)
- npm
- pkg (bundled via `npm run build:exe`)

Steps:
1) Install deps:
   npm install

2) Build .exe (bundles Node runtime + app + assets):
   npm run build:exe
   # output: dist\jamiat-guest-house.exe

3) Run the executable:
   dist\jamiat-guest-house.exe
   # open http://localhost:3000

Data folder (writable):
- DEV (npm start):   ./data
- Packaged (.exe):   %APPDATA%\JamiatGuestHouse\data

Optional: Build an installer with Inno Setup
- Open installer.iss in Inno Setup and Build.
- The installer places the exe into "C:\Program Files\Jamiat Guest House" and creates shortcuts.

Service mode (optional):
- Use NSSM to run as a Windows service, and set env var DISABLE_AUTO_OPEN=1 to suppress browser auto-open.
