const fs = require('fs');
const path = require('path');
const { findThumbnail } = require('./photos');

const LOGO_PATH = path.join(__dirname, 'public', 'novartis-logo.webp');
const LOGO_DATA_URI = fs.existsSync(LOGO_PATH)
  ? `data:image/webp;base64,${fs.readFileSync(LOGO_PATH).toString('base64')}`
  : null;

const WEEKDAY_LABELS = {
  Mo: 'Montag',
  Di: 'Dienstag',
  Mi: 'Mittwoch',
  Do: 'Donnerstag',
  Fr: 'Freitag',
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

function weekdayLabel(code) {
  return WEEKDAY_LABELS[code] || code || '';
}

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-');
  return y && m && d ? `${d}.${m}.${y}` : String(iso);
}

// Titel wie im Editor eingetragen, sonst der bisherige automatische Kopf.
function sheetTitle(sheet) {
  const custom = (sheet.titel || '').trim();
  if (custom) return custom;
  return `Toolbox-Rundgang · Tagesprotokoll — ${weekdayLabel(sheet.weekday)}, ${formatDate(sheet.date)}`;
}

function sheetSubtitle(sheet) {
  const parts = [];
  if ((sheet.titel || '').trim()) {
    parts.push(`${weekdayLabel(sheet.weekday)}, ${formatDate(sheet.date)}`);
  }
  if (sheet.projekt) parts.push(sheet.projekt);
  return parts.join(' · ');
}

// Bevorzugt die verkleinerte Fassung. Das Original einzubetten laesst den
// Export auf hunderte MB anwachsen (siehe photos.js).
function photoDataUri(sheetId, filename, photosDir) {
  if (!filename) return null;
  const thumb = findThumbnail(photosDir, sheetId, filename);
  const filePath = thumb || path.join(photosDir, sheetId, filename);
  if (!fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
  const b64 = fs.readFileSync(filePath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

function buildBereicheRows(bereiche) {
  const rows = [];
  for (let i = 0; i < bereiche.length; i += 2) {
    const left = bereiche[i];
    const right = bereiche[i + 1];
    rows.push(`
      <tr>
        <td class="label">${esc(left.name)}</td>
        <td class="status">${esc(left.status)}</td>
        <td class="label">${right ? esc(right.name) : ''}</td>
        <td class="status">${right ? esc(right.status) : ''}</td>
      </tr>`);
  }
  return rows.join('');
}

function buildFeststellungenRows(feststellungen, sheetId, photosDir) {
  return feststellungen
    .map((f, i) => {
      const uri = photoDataUri(sheetId, f.photoFilename, photosDir);
      const img = uri
        ? `<img src="${uri}" alt="Beweisfoto ${i + 1}" class="beweisfoto">`
        : '';
      return `
      <tr>
        <td class="pos">${i + 1}</td>
        <td>${esc(f.feststellung)}</td>
        <td>${esc(f.bereich)}</td>
        <td>${esc(f.klassifizierung)}</td>
        <td class="center">${esc(f.ampel)}</td>
        <td class="center stopp">${esc(f.stopp)}</td>
        <td>${esc(f.massnahme)}</td>
        <td>${esc(f.verantwortlich)}</td>
        <td class="center">${esc(f.termin)}</td>
        <td class="center">${esc(f.status)}</td>
        <td class="center">${img}</td>
        <td class="center">${esc(f.enablon)}</td>
        <td class="center">${esc(f.erledigtAm)}</td>
      </tr>`;
    })
    .join('');
}

const STYLES = `
  body {
    font-family: Calibri, Arial, sans-serif;
    background: #f4f1ec;
    padding: 24px;
    color: #1a1a1a;
  }
  h1 { font-size: 16pt; margin: 0 0 4px; }
  .subtitle { font-size: 10pt; color: #634329; }
  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 24px;
    border-bottom: 3px solid #634329;
    padding-bottom: 14px;
    margin-bottom: 20px;
  }
  .doc-logo { height: 38px; width: auto; flex-shrink: 0; margin-top: 2px; }
  table { border-collapse: collapse; width: 100%; max-width: 1400px; background: #fff; margin-bottom: 20px; }
  td, th { border: 1px solid #d9d0c3; padding: 5px 7px; font-size: 9pt; vertical-align: top; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  .section-header { background: #634329; color: #fff; font-weight: bold; font-size: 10.5pt; padding: 6px 8px; }
  .kopfdaten td.label { background: #EFE0D3; font-weight: bold; width: 220px; }
  .kopfdaten td.value { background: #FFF7E0; }
  .bereiche td.label { width: 30%; }
  .bereiche td.status { background: #FFF7E0; text-align: center; width: 20%; }
  .feststellungen th { background: #634329; color: #fff; text-align: center; font-size: 8pt; }
  .feststellungen td { font-size: 8.5pt; }
  .feststellungen td.pos { text-align: center; }
  .feststellungen td.center { text-align: center; }
  .beweisfoto { max-width: 110px; max-height: 110px; display: block; margin: 0 auto; }
  .footnote { font-size: 8pt; color: #666; margin-top: 8px; }

  /* --- Gesamtbericht: Deckblatt + ein Blatt je Tag --- */
  .cover-title { font-size: 26pt; margin: 0 0 6px; color: #634329; }
  .cover-sub { font-size: 12pt; color: #634329; margin-bottom: 28px; }
  .uebersicht th { background: #634329; color: #fff; text-align: left; font-size: 9pt; }
  .uebersicht td.center, .uebersicht th.center { text-align: center; }
  .kennzahlen { display: flex; gap: 12px; margin: 0 0 20px; flex-wrap: wrap; }
  .kennzahl {
    background: #fff;
    border: 1px solid #d9d0c3;
    border-radius: 6px;
    padding: 10px 16px;
    min-width: 110px;
  }
  .kennzahl .zahl { font-size: 20pt; font-weight: bold; color: #634329; line-height: 1.1; }
  .kennzahl .bez { font-size: 8.5pt; color: #666; }
  .ampel-gruen { color: #2e7d32; }
  .ampel-gelb { color: #b8860b; }
  .ampel-rot { color: #c62828; }
  .sheet-page { page-break-before: always; break-before: page; }
`;

function docShell(title, body) {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<title>${esc(title)}</title>
<style>${STYLES}</style>
</head>
<body>
${body}
</body>
</html>`;
}

// Inhalt eines einzelnen Tagesblatts - ohne <html>-Rahmen, damit der
// Gesamtbericht mehrere davon aneinanderhaengen kann.
function renderSheetBody(sheet, photosDir) {
  const bereicheRows = buildBereicheRows(sheet.bereiche);
  const feststellungenRows = buildFeststellungenRows(sheet.feststellungen, sheet.id, photosDir);
  const subtitle = sheetSubtitle(sheet);

  return `  <div class="doc-header">
    <div>
      <h1>${esc(sheetTitle(sheet))}</h1>
      ${subtitle ? `<div class="subtitle">${esc(subtitle)}</div>` : ''}
    </div>
    ${LOGO_DATA_URI ? `<img src="${LOGO_DATA_URI}" alt="Novartis" class="doc-logo">` : ''}
  </div>

  <table class="kopfdaten">
    <tr><td class="label">Projekt / Objekt</td><td class="value" colspan="3">${esc(sheet.projekt)}</td></tr>
    <tr><td class="label">Datum des Rundgangs</td><td class="value" colspan="3">${esc(formatDate(sheet.date))}</td></tr>
    <tr><td class="label">Referent / CM</td><td class="value" colspan="3">${esc(sheet.referent)}</td></tr>
    <tr><td class="label">Rundgang durchgeführt (Ja/Nein)</td><td class="value" colspan="3">${esc(sheet.rundgangDurchgefuehrt)}</td></tr>
    <tr><td class="label">Weitere Teilnehmer (Name / Firma)</td><td class="value" colspan="3">${esc(sheet.weitereTeilnehmer)}</td></tr>
  </table>

  <table class="bereiche">
    <tr><td colspan="4" class="section-header">Kontrollierte Bereiche (Status: i.O. / Abweichung / nicht geprüft)</td></tr>
    ${bereicheRows}
  </table>

  <table class="feststellungen">
    <tr><td colspan="13" class="section-header">Feststellungen · Klassifizierung (Novartis) · Massnahmen · Beweisfoto</td></tr>
    <tr>
      <th>Pos.</th><th>Feststellung</th><th>Bereich</th><th>Klassifizierung</th><th>Ampel</th><th>🛑</th>
      <th>Massnahme</th><th>Verantwortlich</th><th>Termin</th><th>Status</th><th>Beweisfoto</th><th>Enablon</th><th>Erledigt am</th>
    </tr>
    ${feststellungenRows || '<tr><td colspan="13" class="center">Keine Feststellungen erfasst</td></tr>'}
  </table>`;
}

function renderSheetHtml(sheet, photosDir) {
  const body = `${renderSheetBody(sheet, photosDir)}

  <div class="footnote">Erzeugt mit dem Wochenbericht-Tool.</div>`;
  return docShell(sheetTitle(sheet), body);
}

function countAmpel(sheets, value) {
  return sheets.reduce(
    (sum, s) => sum + (s.feststellungen || []).filter((f) => f.ampel === value).length,
    0,
  );
}

function buildCover(folderName, sheets) {
  const dates = sheets.map((s) => s.date).filter(Boolean).sort();
  const zeitraum = dates.length
    ? dates.length === 1
      ? formatDate(dates[0])
      : `${formatDate(dates[0])} – ${formatDate(dates[dates.length - 1])}`
    : 'kein Datum';

  const feststellungenGesamt = sheets.reduce((sum, s) => sum + (s.feststellungen || []).length, 0);
  const gruen = countAmpel(sheets, 'Grün');
  const gelb = countAmpel(sheets, 'Gelb');
  const rot = countAmpel(sheets, 'Rot');

  const rows = sheets
    .map(
      (s) => `
      <tr>
        <td>${esc(weekdayLabel(s.weekday))}</td>
        <td>${esc(formatDate(s.date))}</td>
        <td>${esc((s.titel || '').trim())}</td>
        <td>${esc(s.projekt)}</td>
        <td>${esc(s.referent)}</td>
        <td class="center">${esc(s.rundgangDurchgefuehrt)}</td>
        <td class="center">${(s.feststellungen || []).length}</td>
      </tr>`,
    )
    .join('');

  return `  <div class="doc-header">
    <div>
      <h1 class="cover-title">${esc(folderName)}</h1>
      <div class="cover-sub">Gesamt-Wochenbericht · ${esc(zeitraum)} · ${sheets.length} ${sheets.length === 1 ? 'Tagesblatt' : 'Tagesblätter'}</div>
    </div>
    ${LOGO_DATA_URI ? `<img src="${LOGO_DATA_URI}" alt="Novartis" class="doc-logo">` : ''}
  </div>

  <div class="kennzahlen">
    <div class="kennzahl"><div class="zahl">${sheets.length}</div><div class="bez">Tagesblätter</div></div>
    <div class="kennzahl"><div class="zahl">${feststellungenGesamt}</div><div class="bez">Feststellungen</div></div>
    <div class="kennzahl"><div class="zahl ampel-gruen">${gruen}</div><div class="bez">Ampel grün</div></div>
    <div class="kennzahl"><div class="zahl ampel-gelb">${gelb}</div><div class="bez">Ampel gelb</div></div>
    <div class="kennzahl"><div class="zahl ampel-rot">${rot}</div><div class="bez">Ampel rot</div></div>
  </div>

  <table class="uebersicht">
    <tr><td colspan="7" class="section-header">Übersicht der enthaltenen Tagesblätter</td></tr>
    <tr>
      <th>Wochentag</th><th>Datum</th><th>Titel</th><th>Projekt / Objekt</th><th>Referent / CM</th>
      <th class="center">Rundgang</th><th class="center">Feststellungen</th>
    </tr>
    ${rows || '<tr><td colspan="7" class="center">Keine Tagesblätter in diesem Ordner</td></tr>'}
  </table>`;
}

// Gesamtbericht: Deckblatt mit Uebersicht, danach jedes Tagesblatt auf eigener Seite.
function renderFolderHtml(folderName, sheets, photosDir) {
  const sorted = [...sheets].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const pages = sorted
    .map((sheet) => `  <div class="sheet-page">\n${renderSheetBody(sheet, photosDir)}\n  </div>`)
    .join('\n\n');

  const body = `${buildCover(folderName, sorted)}

${pages}

  <div class="footnote">Erzeugt mit dem Wochenbericht-Tool.</div>`;

  return docShell(`${folderName} – Gesamt-Wochenbericht`, body);
}

module.exports = { renderSheetHtml, renderFolderHtml, sheetTitle };
