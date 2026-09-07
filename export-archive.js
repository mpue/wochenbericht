const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const db = require('./db');

/**
 * Vollstaendiger Datenexport als ZIP — Stammdaten als JSON, Fotos im Original.
 *
 * Aufbau des Archivs:
 *   wochenbericht.json      Ordner + Tagesblaetter inkl. aller Felder
 *   photos/<sheetId>/<datei>  Originalfotos (keine Thumbnails, die entstehen neu)
 *   README.txt              Kurzbeschreibung des Formats
 *
 * Gegenstueck ist der Import im cflux-Modul "Berichte".
 */

const FORMAT = 'wochenbericht-export';
const FORMAT_VERSION = 1;
const MANIFEST_NAME = 'wochenbericht.json';

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.bmp': 'image/bmp',
};

function mimeForFile(filename) {
  return MIME_BY_EXT[path.extname(filename).toLowerCase()] || 'application/octet-stream';
}

const UMLAUTE = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss' };

function safeFilename(str, fallback) {
  const cleaned = String(str || '')
    .replace(/[äöüÄÖÜß]/g, (c) => UMLAUTE[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

const README = `Wochenbericht-Datenexport
=========================

${MANIFEST_NAME}
  Alle Ordner und Tagesblaetter mit saemtlichen Feldern (Bereiche,
  Feststellungen, Fotozuordnung). Format "${FORMAT}", Version ${FORMAT_VERSION}.

photos/<sheetId>/<datei>
  Die Originalfotos. Der Pfad steht bei jedem Foto im Manifest unter "path".
  Verkleinerte Vorschaubilder sind nicht enthalten, die werden beim Import
  bzw. beim naechsten Start neu erzeugt.

Dieses Archiv laesst sich in cflux unter "Rundgangsberichte" importieren.
`;

/**
 * Sammelt die zu exportierenden Blaetter.
 * Ohne Filter: alles. Mit folderId/sheetId entsprechend eingeschraenkt.
 */
function collectSheets({ folderId, sheetId }) {
  if (sheetId) {
    const sheet = db.getSheet(sheetId);
    return sheet ? [sheet] : [];
  }
  if (folderId) {
    return db.getSheetsByFolder(folderId);
  }
  return db.listSheets().map((s) => db.getSheet(s.id)).filter(Boolean);
}

function archiveName({ folderId, sheetId }) {
  if (sheetId) {
    const sheet = db.getSheet(sheetId);
    return safeFilename(sheet && (sheet.titel || `Rundgang_${sheet.weekday}_${sheet.date}`), 'Rundgang');
  }
  if (folderId) {
    const folder = db.getFolder(folderId);
    return safeFilename(folder && `Wochenbericht_${folder.name}`, 'Wochenbericht');
  }
  return `Wochenbericht_Export_${new Date().toISOString().slice(0, 10)}`;
}

/** Baut das ZIP im Speicher und liefert Puffer, Dateiname und Kennzahlen. */
function buildArchive({ folderId = null, sheetId = null } = {}) {
  const sheets = collectSheets({ folderId, sheetId });
  if (!sheets.length) return null;

  const usedFolderIds = new Set(sheets.map((s) => s.folderId).filter(Boolean));
  const folders = db.listFolders().filter((f) => (folderId ? f.id === folderId : usedFolderIds.has(f.id)));

  const zip = new AdmZip();
  const missingPhotos = [];
  let photoCount = 0;
  let photoBytes = 0;

  const exportedSheets = sheets.map((sheet) => {
    const photos = (sheet.photos || []).map((photo) => {
      const source = path.join(db.PHOTOS_DIR, sheet.id, photo.filename);
      const archivePath = `photos/${sheet.id}/${photo.filename}`;

      if (!fs.existsSync(source)) {
        missingPhotos.push(archivePath);
        return { ...photo, path: archivePath, missing: true };
      }

      const content = fs.readFileSync(source);
      zip.addFile(archivePath, content);
      photoCount += 1;
      photoBytes += content.length;

      return {
        ...photo,
        path: archivePath,
        mimeType: mimeForFile(photo.filename),
        fileSize: content.length,
      };
    });

    return { ...sheet, photos };
  });

  const manifest = {
    format: FORMAT,
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    source: { app: 'wochenbericht', scope: sheetId ? 'sheet' : folderId ? 'folder' : 'all' },
    counts: {
      folders: folders.length,
      sheets: exportedSheets.length,
      photos: photoCount,
      photoBytes,
    },
    missingPhotos,
    folders,
    sheets: exportedSheets,
  };

  zip.addFile(MANIFEST_NAME, Buffer.from(JSON.stringify(manifest, null, 2), 'utf-8'));
  zip.addFile('README.txt', Buffer.from(README, 'utf-8'));

  return {
    buffer: zip.toBuffer(),
    filename: archiveName({ folderId, sheetId }),
    counts: manifest.counts,
    missingPhotos,
  };
}

module.exports = { buildArchive, FORMAT, FORMAT_VERSION, MANIFEST_NAME };
