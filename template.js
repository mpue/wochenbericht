const fs = require('fs');
const path = require('path');

const LOGO_PATH = path.join(__dirname, 'public', 'novartis-logo.webp');
const LOGO_DATA_URI = fs.existsSync(LOGO_PATH)
  ? `data:image/webp;base64,${fs.readFileSync(LOGO_PATH).toString('base64')}`
  : null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

function photoDataUri(sheetId, filename, photosDir) {
  if (!filename) return null;
  const filePath = path.join(photosDir, sheetId, filename);
  if (!fs.existsSync(filePath)) return null;
  const ext = path.extname(filename).slice(1).toLowerCase();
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
        <td class="center">${esc(f.erledigtAm)}</td>
        <td class="center">${esc(f.enablon)}</td>
        <td class="center">${img}</td>
      </tr>`;
    })
    .join('');
}

function renderSheetHtml(sheet, photosDir) {
  const bereicheRows = buildBereicheRows(sheet.bereiche);
  const feststellungenRows = buildFeststellungenRows(sheet.feststellungen, sheet.id, photosDir);

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<title>Toolbox-Rundgang ${esc(sheet.weekday)} – ${esc(sheet.date)}</title>
<style>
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
</style>
</head>
<body>
  <div class="doc-header">
    <div>
      <h1>Toolbox-Rundgang · Tagesprotokoll — ${esc(sheet.weekday)}, ${esc(sheet.date)}</h1>
      <div class="subtitle">${esc(sheet.projekt)}</div>
    </div>
    ${LOGO_DATA_URI ? `<img src="${LOGO_DATA_URI}" alt="Novartis" class="doc-logo">` : ''}
  </div>

  <table class="kopfdaten">
    <tr><td class="label">Projekt / Objekt</td><td class="value" colspan="3">${esc(sheet.projekt)}</td></tr>
    <tr><td class="label">Datum des Rundgangs</td><td class="value" colspan="3">${esc(sheet.date)}</td></tr>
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
      <th>Massnahme</th><th>Verantwortlich</th><th>Termin</th><th>Status</th><th>Erledigt am</th><th>Enablon</th><th>Beweisfoto</th>
    </tr>
    ${feststellungenRows || '<tr><td colspan="13" class="center">Keine Feststellungen erfasst</td></tr>'}
  </table>

  <div class="footnote">Erzeugt mit dem Wochenbericht-Tool.</div>
</body>
</html>`;
}

module.exports = { renderSheetHtml };
