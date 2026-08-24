const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PHOTOS_DIR = path.join(DATA_DIR, 'photos');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ sheets: [] }, null, 2));

const BEREICHE_TEMPLATE = [
  'Arbeiten in der Höhe',
  'Heben von Lasten / Kran',
  'Arbeitssicherheit allgemein',
  'PPE / PSA',
  'Ordnung und Sauberkeit',
  'Absturzstellen',
  'Alarmierung / Notfall',
  'Elektrosicherheit',
  'Lärmbelästigung',
  'Altlasten',
  'Grundwasser',
  'Brandschutz',
  'Verkehrswege / Fussgänger',
  'Schneid-/Baggerarbeiten (pSIF-Fokus)',
];

function read() {
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
}

function write(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function listSheets() {
  return read().sheets.map((s) => ({
    id: s.id,
    weekday: s.weekday,
    date: s.date,
    projekt: s.projekt,
    referent: s.referent,
    updatedAt: s.updatedAt,
  }));
}

function getSheet(id) {
  return read().sheets.find((s) => s.id === id) || null;
}

function createSheet({ weekday, date, projekt, referent }) {
  const data = read();
  const id = require('uuid').v4();
  const now = new Date().toISOString();
  const sheet = {
    id,
    weekday,
    date,
    projekt: projekt || '',
    referent: referent || '',
    rundgangDurchgefuehrt: '',
    weitereTeilnehmer: '',
    bereiche: BEREICHE_TEMPLATE.map((name) => ({ name, status: '' })),
    feststellungen: [],
    photos: [],
    createdAt: now,
    updatedAt: now,
  };
  data.sheets.push(sheet);
  write(data);
  return sheet;
}

function updateSheet(id, patch) {
  const data = read();
  const idx = data.sheets.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const sheet = data.sheets[idx];
  const allowed = [
    'weekday',
    'date',
    'projekt',
    'referent',
    'rundgangDurchgefuehrt',
    'weitereTeilnehmer',
    'bereiche',
    'feststellungen',
  ];
  for (const key of allowed) {
    if (patch[key] !== undefined) sheet[key] = patch[key];
  }
  sheet.updatedAt = new Date().toISOString();
  data.sheets[idx] = sheet;
  write(data);
  return sheet;
}

function deleteSheet(id) {
  const data = read();
  const sheet = data.sheets.find((s) => s.id === id);
  data.sheets = data.sheets.filter((s) => s.id !== id);
  write(data);
  const dir = path.join(PHOTOS_DIR, id);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  return sheet;
}

function addPhoto(sheetId, photo) {
  const data = read();
  const sheet = data.sheets.find((s) => s.id === sheetId);
  if (!sheet) return null;
  sheet.photos.push(photo);
  sheet.updatedAt = new Date().toISOString();
  write(data);
  return photo;
}

function deletePhoto(sheetId, photoId) {
  const data = read();
  const sheet = data.sheets.find((s) => s.id === sheetId);
  if (!sheet) return null;
  const photo = sheet.photos.find((p) => p.id === photoId);
  sheet.photos = sheet.photos.filter((p) => p.id !== photoId);
  sheet.feststellungen.forEach((f) => {
    if (f.photoId === photoId) f.photoId = null;
  });
  write(data);
  if (photo) {
    const filePath = path.join(PHOTOS_DIR, sheetId, photo.filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  return photo;
}

module.exports = {
  DATA_DIR,
  PHOTOS_DIR,
  BEREICHE_TEMPLATE,
  listSheets,
  getSheet,
  createSheet,
  updateSheet,
  deleteSheet,
  addPhoto,
  deletePhoto,
};
