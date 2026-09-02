const fs = require('fs');
const path = require('path');

// Fotos kommen direkt vom Handy und sind mehrere Megabyte gross, werden im
// Export aber nur in einem 110px-Kaestchen gezeigt. Ohne Verkleinerung waechst
// ein Wochenbericht auf hunderte MB und Chromium stirbt beim PDF-Erzeugen.
const THUMB_DIRNAME = 'thumbs';
const THUMB_MAX_PX = 700;
const THUMB_QUALITY = 75;

function thumbPath(photosDir, sheetId, filename) {
  const base = path.basename(filename, path.extname(filename));
  return path.join(photosDir, sheetId, THUMB_DIRNAME, `${base}.jpg`);
}

// Liefert den Pfad zum verkleinerten Bild, oder null wenn keines existiert.
function findThumbnail(photosDir, sheetId, filename) {
  if (!filename) return null;
  const target = thumbPath(photosDir, sheetId, filename);
  return fs.existsSync(target) ? target : null;
}

async function ensureThumbnail(photosDir, sheetId, filename) {
  const source = path.join(photosDir, sheetId, filename);
  const target = thumbPath(photosDir, sheetId, filename);
  if (!fs.existsSync(source)) return null;
  if (fs.existsSync(target)) return target;

  try {
    const sharp = require('sharp');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await sharp(source)
      .rotate() // EXIF-Ausrichtung anwenden, sonst liegen Handyfotos quer
      .resize({ width: THUMB_MAX_PX, height: THUMB_MAX_PX, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: THUMB_QUALITY })
      .toFile(target);
    return target;
  } catch (err) {
    console.error(`Thumbnail fehlgeschlagen (${sheetId}/${filename}):`, err.message);
    return null;
  }
}

function deleteThumbnail(photosDir, sheetId, filename) {
  const target = thumbPath(photosDir, sheetId, filename);
  if (fs.existsSync(target)) fs.unlinkSync(target);
}

// Einmalig fuer Bestandsfotos: erzeugt fehlende Verkleinerungen im Hintergrund.
async function backfillThumbnails(photosDir, sheets) {
  const todo = [];
  for (const sheet of sheets) {
    for (const photo of sheet.photos || []) {
      if (!findThumbnail(photosDir, sheet.id, photo.filename)) {
        todo.push({ sheetId: sheet.id, filename: photo.filename });
      }
    }
  }
  if (!todo.length) return 0;

  console.log(`Erzeuge ${todo.length} fehlende Foto-Verkleinerung(en)...`);
  let done = 0;
  for (const item of todo) {
    if (await ensureThumbnail(photosDir, item.sheetId, item.filename)) done += 1;
  }
  console.log(`Foto-Verkleinerungen fertig: ${done} von ${todo.length}.`);
  return done;
}

module.exports = {
  THUMB_DIRNAME,
  findThumbnail,
  ensureThumbnail,
  deleteThumbnail,
  backfillThumbnails,
};
