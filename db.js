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
  const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
  if (!Array.isArray(data.folders)) data.folders = [];
  data.sheets.forEach((s) => {
    if (s.folderId === undefined) s.folderId = null;
  });
  return data;
}

function write(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function listSheets() {
  return read().sheets.map((s) => ({
    id: s.id,
    weekday: s.weekday,
    date: s.date,
    titel: s.titel || '',
    projekt: s.projekt,
    referent: s.referent,
    folderId: s.folderId || null,
    updatedAt: s.updatedAt,
  }));
}

function getSheet(id) {
  return read().sheets.find((s) => s.id === id) || null;
}

function createSheet({ weekday, date, titel, projekt, referent, folderId }) {
  const data = read();
  const id = require('uuid').v4();
  const now = new Date().toISOString();
  const sheet = {
    id,
    weekday,
    date,
    titel: titel || '',
    projekt: projekt || '',
    referent: referent || '',
    folderId: folderId || null,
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
    'titel',
    'projekt',
    'referent',
    'rundgangDurchgefuehrt',
    'weitereTeilnehmer',
    'bereiche',
    'feststellungen',
    'folderId',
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

// Volle Sheets eines Ordners, nach Datum sortiert (fuer den Gesamtbericht).
function getSheetsByFolder(folderId) {
  return read()
    .sheets.filter((s) => (s.folderId || null) === (folderId || null))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
}

function getFolder(id) {
  return read().folders.find((f) => f.id === id) || null;
}

// --- Ordner ---

function listFolders() {
  return read()
    .folders.slice()
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

const MAX_FOLDER_NAME = 80;

function normalizeFolderName(name) {
  return (name || '').trim().slice(0, MAX_FOLDER_NAME);
}

function createFolder({ name }) {
  const data = read();
  const folder = {
    id: require('uuid').v4(),
    name: normalizeFolderName(name) || 'Neuer Ordner',
    createdAt: new Date().toISOString(),
  };
  data.folders.push(folder);
  write(data);
  return folder;
}

function renameFolder(id, name) {
  const data = read();
  const folder = data.folders.find((f) => f.id === id);
  if (!folder) return null;
  const trimmed = normalizeFolderName(name);
  if (!trimmed) return null;
  folder.name = trimmed;
  write(data);
  return folder;
}

// Ordner löschen: enthaltene Berichte bleiben erhalten und landen wieder in "Ohne Ordner".
function deleteFolder(id) {
  const data = read();
  const folder = data.folders.find((f) => f.id === id);
  if (!folder) return null;
  data.folders = data.folders.filter((f) => f.id !== id);
  data.sheets.forEach((s) => {
    if (s.folderId === id) s.folderId = null;
  });
  write(data);
  return folder;
}

function moveSheet(sheetId, folderId) {
  const data = read();
  const sheet = data.sheets.find((s) => s.id === sheetId);
  if (!sheet) return null;
  if (folderId && !data.folders.some((f) => f.id === folderId)) return null;
  sheet.folderId = folderId || null;
  sheet.updatedAt = new Date().toISOString();
  write(data);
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
  listFolders,
  getFolder,
  getSheetsByFolder,
  createFolder,
  renameFolder,
  deleteFolder,
  moveSheet,
  createSheet,
  updateSheet,
  deleteSheet,
  addPhoto,
  deletePhoto,
};
