const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const db = require('./db');
const { renderSheetHtml, renderFolderHtml } = require('./template');
const photos = require('./photos');
const { buildArchive } = require('./export-archive');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// --- Ordner ---

app.get('/api/folders', (req, res) => {
  res.json(db.listFolders());
});

app.post('/api/folders', (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Name ist erforderlich' });
  res.status(201).json(db.createFolder({ name }));
});

app.put('/api/folders/:id', (req, res) => {
  const folder = db.renameFolder(req.params.id, req.body.name);
  if (!folder) return res.status(404).json({ error: 'Ordner nicht gefunden' });
  res.json(folder);
});

app.delete('/api/folders/:id', (req, res) => {
  const folder = db.deleteFolder(req.params.id);
  if (!folder) return res.status(404).json({ error: 'Ordner nicht gefunden' });
  res.json({ ok: true });
});

// --- Sheets ---

app.get('/api/sheets', (req, res) => {
  res.json(db.listSheets());
});

app.get('/api/sheets/:id', (req, res) => {
  const sheet = db.getSheet(req.params.id);
  if (!sheet) return res.status(404).json({ error: 'Sheet nicht gefunden' });
  res.json(sheet);
});

app.post('/api/sheets', (req, res) => {
  const { weekday, date, projekt, referent, folderId } = req.body;
  if (!weekday || !date) {
    return res.status(400).json({ error: 'weekday und date sind erforderlich' });
  }
  const sheet = db.createSheet({ weekday, date, projekt, referent, folderId });
  res.status(201).json(sheet);
});

app.put('/api/sheets/:id/folder', (req, res) => {
  const sheet = db.moveSheet(req.params.id, req.body.folderId || null);
  if (!sheet) return res.status(404).json({ error: 'Sheet oder Ordner nicht gefunden' });
  res.json(sheet);
});

app.put('/api/sheets/:id', (req, res) => {
  const sheet = db.updateSheet(req.params.id, req.body);
  if (!sheet) return res.status(404).json({ error: 'Sheet nicht gefunden' });
  res.json(sheet);
});

app.delete('/api/sheets/:id', (req, res) => {
  const sheet = db.deleteSheet(req.params.id);
  if (!sheet) return res.status(404).json({ error: 'Sheet nicht gefunden' });
  res.json({ ok: true });
});

// --- Photos ---

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(db.PHOTOS_DIR, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const id = uuidv4();
      const ext = path.extname(file.originalname) || '.jpg';
      cb(null, `${id}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype)) return cb(new Error('Nur Bilddateien erlaubt'));
    cb(null, true);
  },
});

app.post('/api/sheets/:id/photos', upload.array('photos', 100), async (req, res) => {
  const sheet = db.getSheet(req.params.id);
  if (!sheet) return res.status(404).json({ error: 'Sheet nicht gefunden' });

  const saved = [];
  for (const file of req.files || []) {
    const photo = {
      id: uuidv4(),
      filename: file.filename,
      originalName: file.originalname,
    };
    db.addPhoto(req.params.id, photo);
    await photos.ensureThumbnail(db.PHOTOS_DIR, req.params.id, file.filename);
    saved.push(photo);
  }

  res.status(201).json(saved);
});

app.get('/api/sheets/:id/photos/:filename', (req, res) => {
  // ?thumb=1 liefert die verkleinerte Fassung; fehlt sie, das Original.
  if (req.query.thumb) {
    const thumb = photos.findThumbnail(db.PHOTOS_DIR, req.params.id, req.params.filename);
    if (thumb) return res.sendFile(thumb);
  }
  const filePath = path.join(db.PHOTOS_DIR, req.params.id, req.params.filename);
  if (!fs.existsSync(filePath)) return res.status(404).end();
  res.sendFile(filePath);
});

app.delete('/api/sheets/:id/photos/:photoId', (req, res) => {
  const photo = db.deletePhoto(req.params.id, req.params.photoId);
  if (!photo) return res.status(404).json({ error: 'Foto nicht gefunden' });
  photos.deleteThumbnail(db.PHOTOS_DIR, req.params.id, photo.filename);
  res.json({ ok: true });
});

// --- Export ---

const UMLAUTE = { 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'Ä': 'Ae', 'Ö': 'Oe', 'Ü': 'Ue', 'ß': 'ss' };

// Dateinamen auf ASCII reduzieren - Titel und Ordnernamen sind freier Text,
// und Content-Disposition vertraegt keine Umlaute ohne Sonderkodierung.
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

function sendHtml(res, html, filename) {
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.html"`);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
}

async function sendPdf(res, html, filename) {
  let browser;
  try {
    const puppeteer = require('puppeteer-core');
    browser = await puppeteer.launch({
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      headless: 'new',
      // /dev/shm ist in Docker nur 64MB gross - ohne das Flag stirbt Chromium
      // bei bildreichen Berichten mit "Target closed".
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfData = await page.pdf({
      format: 'A4',
      landscape: true,
      printBackground: true,
      margin: { top: '10mm', bottom: '10mm', left: '8mm', right: '8mm' },
    });
    const pdfBuffer = Buffer.from(pdfData);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', pdfBuffer.length);
    res.end(pdfBuffer);
  } catch (err) {
    console.error('PDF generation failed:', err);
    res.status(500).json({ error: 'PDF-Erzeugung fehlgeschlagen', details: err.message });
  } finally {
    if (browser) await browser.close();
  }
}

function sheetFilename(sheet) {
  return safeFilename(sheet.titel, `Rundgang_${sheet.weekday}_${sheet.date}`);
}

app.get('/api/sheets/:id/export.html', (req, res) => {
  const sheet = db.getSheet(req.params.id);
  if (!sheet) return res.status(404).json({ error: 'Sheet nicht gefunden' });
  sendHtml(res, renderSheetHtml(sheet, db.PHOTOS_DIR), sheetFilename(sheet));
});

app.get('/api/sheets/:id/export.pdf', async (req, res) => {
  const sheet = db.getSheet(req.params.id);
  if (!sheet) return res.status(404).json({ error: 'Sheet nicht gefunden' });
  await sendPdf(res, renderSheetHtml(sheet, db.PHOTOS_DIR), sheetFilename(sheet));
});

// --- Gesamtbericht: alle Tagesblaetter eines Ordners in einem Dokument ---

function collectFolderExport(folderId) {
  const folder = db.getFolder(folderId);
  if (!folder) return null;
  const sheets = db.getSheetsByFolder(folderId);
  return {
    folder,
    sheets,
    html: renderFolderHtml(folder.name, sheets, db.PHOTOS_DIR),
    filename: safeFilename(`Wochenbericht_${folder.name}`, `Wochenbericht_${folderId}`),
  };
}

app.get('/api/folders/:id/export.html', (req, res) => {
  const data = collectFolderExport(req.params.id);
  if (!data) return res.status(404).json({ error: 'Ordner nicht gefunden' });
  if (!data.sheets.length) return res.status(400).json({ error: 'Der Ordner enthält keine Tagesblätter' });
  sendHtml(res, data.html, data.filename);
});

app.get('/api/folders/:id/export.pdf', async (req, res) => {
  const data = collectFolderExport(req.params.id);
  if (!data) return res.status(404).json({ error: 'Ordner nicht gefunden' });
  if (!data.sheets.length) return res.status(400).json({ error: 'Der Ordner enthält keine Tagesblätter' });
  await sendPdf(res, data.html, data.filename);
});

// --- Datenexport: alles (oder ein Ordner / ein Tag) als ZIP mit Originalfotos ---

app.get('/api/export.zip', (req, res) => {
  const { folderId, sheetId } = req.query;

  if (folderId && !db.getFolder(folderId)) {
    return res.status(404).json({ error: 'Ordner nicht gefunden' });
  }
  if (sheetId && !db.getSheet(sheetId)) {
    return res.status(404).json({ error: 'Sheet nicht gefunden' });
  }

  try {
    const archive = buildArchive({ folderId: folderId || null, sheetId: sheetId || null });
    if (!archive) return res.status(400).json({ error: 'Keine Daten zum Exportieren' });

    if (archive.missingPhotos.length) {
      console.warn(`Export: ${archive.missingPhotos.length} Foto(s) fehlen auf der Platte.`);
    }

    res.setHeader('Content-Disposition', `attachment; filename="${archive.filename}.zip"`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', archive.buffer.length);
    res.end(archive.buffer);
  } catch (err) {
    console.error('Datenexport fehlgeschlagen:', err);
    res.status(500).json({ error: 'Datenexport fehlgeschlagen', details: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Wochenbericht-Tool läuft auf Port ${PORT}`);
  // Bestandsfotos nachtraeglich verkleinern, ohne den Start zu blockieren.
  photos
    .backfillThumbnails(db.PHOTOS_DIR, db.listSheets().map((s) => db.getSheet(s.id)))
    .catch((err) => console.error('Backfill der Foto-Verkleinerungen fehlgeschlagen:', err.message));
});
