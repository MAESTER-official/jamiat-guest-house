const fs = require('fs');
const path = require('path');
const os = require('os');

function getWritableDataDir() {
  if (process.pkg) {
    const base =
      process.env.APPDATA ||
      process.env.LOCALAPPDATA ||
      path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(base, 'JamiatGuestHouse', 'data');
  }
  return path.join(__dirname, '..', 'data');
}

const dataDir = getWritableDataDir();
fs.mkdirSync(dataDir, { recursive: true });

function ensureFile(name, fallback) {
  const file = path.join(dataDir, name);
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(fallback, null, 2));
  return file;
}
function readJSON(name, fallback = []) {
  const file = ensureFile(name, fallback);
  try { return JSON.parse(fs.readFileSync(file, 'utf8') || '[]'); }
  catch(e){ fs.writeFileSync(file, JSON.stringify(fallback, null, 2)); return fallback; }
}
function writeJSON(name, data) {
  const file = ensureFile(name, []);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
function genId(){ return Math.random().toString(36).slice(2,8)+Date.now().toString(36).slice(-6); }

module.exports = { readJSON, writeJSON, genId };
