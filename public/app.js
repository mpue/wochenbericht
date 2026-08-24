const state = {
  sheets: [],
  current: null, // full sheet object being edited
};

const el = (id) => document.getElementById(id);

const KLASSIFIZIERUNGEN = [
  '',
  '✅ Safe Behavior / Positive Beobachtung',
  '⚠️ Unsafe Condition (unsicherer Zustand)',
  '⚠️ Unsafe Act (unsichere Handlung)',
  '🧤 Good Catch',
  '⚡ Near Miss (Beinaheunfall)',
  '🔺 pSIF (Potential Serious Injury/Fatality)',
  '🩹 FAC (First Aid Case)',
  '🏥 MTC / Recordable Incident',
  '⛔ RWC (Restricted Work Case)',
  '📋 LTI (Lost Time Injury)',
  '🚨 SIF / Fatality',
];

const AMPEL = ['', 'Grün', 'Gelb', 'Rot'];
const STATUS_OPTIONS = ['', 'Offen', 'In Bearbeitung', 'Erledigt'];
const BEREICH_STATUS = ['', 'i.O.', 'Abweichung', 'nicht geprüft'];

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Fehler');
  }
  return res.status === 204 ? null : res.json();
}

// --- Sidebar ---

async function loadSheetList() {
  state.sheets = await api('/api/sheets');
  renderSheetList();
}

function renderSheetList() {
  const list = el('sheetList');
  list.innerHTML = '';
  const sorted = [...state.sheets].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  for (const s of sorted) {
    const li = document.createElement('li');
    li.className = state.current && state.current.id === s.id ? 'active' : '';
    li.innerHTML = `<div>${weekdayLabel(s.weekday)}, ${formatDate(s.date)}</div>
                    <div class="sheet-meta">${escapeHtml(s.projekt || '')}</div>`;
    li.addEventListener('click', () => selectSheet(s.id));
    list.appendChild(li);
  }
}

function weekdayLabel(code) {
  return { Mo: 'Montag', Di: 'Dienstag', Mi: 'Mittwoch', Do: 'Donnerstag', Fr: 'Freitag' }[code] || code;
}

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// --- New sheet modal ---

el('newSheetBtn').addEventListener('click', () => {
  el('new_weekday').value = 'Mo';
  el('new_date').value = new Date().toISOString().slice(0, 10);
  el('new_projekt').value = '';
  el('new_referent').value = '';
  el('newSheetModal').classList.remove('hidden');
});

el('cancelNewSheet').addEventListener('click', () => {
  el('newSheetModal').classList.add('hidden');
});

el('confirmNewSheet').addEventListener('click', async () => {
  const payload = {
    weekday: el('new_weekday').value,
    date: el('new_date').value,
    projekt: el('new_projekt').value,
    referent: el('new_referent').value,
  };
  if (!payload.date) {
    alert('Bitte ein Datum wählen.');
    return;
  }
  const sheet = await api('/api/sheets', { method: 'POST', body: JSON.stringify(payload) });
  el('newSheetModal').classList.add('hidden');
  await loadSheetList();
  selectSheet(sheet.id);
});

// --- Sheet editor ---

async function selectSheet(id) {
  state.current = await api(`/api/sheets/${id}`);
  renderSheetList();
  renderEditor();
}

function renderEditor() {
  const s = state.current;
  if (!s) {
    el('emptyState').classList.remove('hidden');
    el('editor').classList.add('hidden');
    return;
  }
  el('emptyState').classList.add('hidden');
  el('editor').classList.remove('hidden');
  el('editorTitle').textContent = `${weekdayLabel(s.weekday)}, ${formatDate(s.date)}`;

  el('f_weekday').value = s.weekday;
  el('f_date').value = s.date;
  el('f_projekt').value = s.projekt || '';
  el('f_referent').value = s.referent || '';
  el('f_rundgang').value = s.rundgangDurchgefuehrt || '';
  el('f_teilnehmer').value = s.weitereTeilnehmer || '';

  renderBereiche(s.bereiche);
  renderPhotoGallery(s.photos);
  renderFeststellungen(s.feststellungen, s.photos);
  el('saveStatus').textContent = `Zuletzt gespeichert: ${new Date(s.updatedAt).toLocaleString('de-DE')}`;
}

function renderBereiche(bereiche) {
  const grid = el('bereicheGrid');
  grid.innerHTML = '';
  bereiche.forEach((b, i) => {
    const name = document.createElement('div');
    name.className = 'area-name';
    name.textContent = b.name;
    const select = document.createElement('select');
    select.dataset.index = i;
    BEREICH_STATUS.forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt;
      o.textContent = opt || '—';
      if (opt === b.status) o.selected = true;
      select.appendChild(o);
    });
    grid.appendChild(name);
    grid.appendChild(select);
  });
}

function renderPhotoGallery(photos) {
  const gallery = el('photoGallery');
  gallery.innerHTML = '';
  if (!photos || !photos.length) {
    gallery.innerHTML = '<p class="hint">Noch keine Bilder hochgeladen.</p>';
    return;
  }
  photos.forEach((p) => {
    const div = document.createElement('div');
    div.className = 'photo-thumb';
    div.innerHTML = `
      <img src="/api/sheets/${state.current.id}/photos/${p.filename}" alt="${escapeHtml(p.originalName)}">
      <div title="${escapeHtml(p.originalName)}">${escapeHtml(truncate(p.originalName, 14))}</div>
      <button data-photo-id="${p.id}">entfernen</button>
    `;
    div.querySelector('button').addEventListener('click', async () => {
      await api(`/api/sheets/${state.current.id}/photos/${p.id}`, { method: 'DELETE' });
      state.current = await api(`/api/sheets/${state.current.id}`);
      renderPhotoGallery(state.current.photos);
      renderFeststellungen(state.current.feststellungen, state.current.photos);
    });
    gallery.appendChild(div);
  });
}

function truncate(str, n) {
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
}

function renderFeststellungen(rows, photos) {
  const body = el('feststellungenBody');
  body.innerHTML = '';
  rows.forEach((row, i) => {
    body.appendChild(buildFeststellungRow(row, i, photos));
  });
}

function buildFeststellungRow(row, index, photos) {
  const tr = document.createElement('tr');
  tr.dataset.index = index;

  const photoOptions = (photos || [])
    .map((p) => `<option value="${p.id}" ${row.photoId === p.id ? 'selected' : ''}>${escapeHtml(truncate(p.originalName, 20))}</option>`)
    .join('');

  tr.innerHTML = `
    <td class="pos-cell">${index + 1}</td>
    <td><input type="text" data-field="feststellung" value="${escapeHtml(row.feststellung || '')}"></td>
    <td><input type="text" data-field="bereich" value="${escapeHtml(row.bereich || '')}"></td>
    <td>
      <select data-field="klassifizierung">
        ${KLASSIFIZIERUNGEN.map((k) => `<option value="${escapeHtml(k)}" ${row.klassifizierung === k ? 'selected' : ''}>${escapeHtml(k) || '—'}</option>`).join('')}
      </select>
    </td>
    <td>
      <select data-field="ampel">
        ${AMPEL.map((a) => `<option value="${a}" ${row.ampel === a ? 'selected' : ''}>${a || '—'}</option>`).join('')}
      </select>
    </td>
    <td><input type="text" data-field="massnahme" value="${escapeHtml(row.massnahme || '')}"></td>
    <td><input type="text" data-field="verantwortlich" value="${escapeHtml(row.verantwortlich || '')}"></td>
    <td><input type="date" data-field="termin" value="${row.termin || ''}"></td>
    <td>
      <select data-field="status">
        ${STATUS_OPTIONS.map((s) => `<option value="${s}" ${row.status === s ? 'selected' : ''}>${s || '—'}</option>`).join('')}
      </select>
    </td>
    <td><input type="date" data-field="erledigtAm" value="${row.erledigtAm || ''}"></td>
    <td>
      <select data-field="enablon">
        <option value="" ${!row.enablon ? 'selected' : ''}>—</option>
        <option value="Ja" ${row.enablon === 'Ja' ? 'selected' : ''}>Ja</option>
        <option value="Nein" ${row.enablon === 'Nein' ? 'selected' : ''}>Nein</option>
      </select>
    </td>
    <td>
      <div class="photo-select-wrap">
        <select data-field="photoId">
          <option value="">— kein Foto —</option>
          ${photoOptions}
        </select>
      </div>
    </td>
    <td><button class="remove-row" title="Zeile entfernen">✕</button></td>
  `;

  tr.querySelector('.remove-row').addEventListener('click', () => {
    state.current.feststellungen.splice(index, 1);
    renderFeststellungen(state.current.feststellungen, state.current.photos);
  });

  return tr;
}

el('addRowBtn').addEventListener('click', () => {
  if (state.current.feststellungen.length >= 20) {
    alert('Maximal 20 Feststellungen pro Tag.');
    return;
  }
  state.current.feststellungen.push({
    feststellung: '', bereich: '', klassifizierung: '', ampel: '', stopp: '',
    massnahme: '', verantwortlich: '', termin: '', status: '', erledigtAm: '',
    enablon: '', photoId: null,
  });
  renderFeststellungen(state.current.feststellungen, state.current.photos);
});

function collectFormIntoState() {
  const s = state.current;
  s.weekday = el('f_weekday').value;
  s.date = el('f_date').value;
  s.projekt = el('f_projekt').value;
  s.referent = el('f_referent').value;
  s.rundgangDurchgefuehrt = el('f_rundgang').value;
  s.weitereTeilnehmer = el('f_teilnehmer').value;

  document.querySelectorAll('#bereicheGrid select').forEach((sel) => {
    s.bereiche[Number(sel.dataset.index)].status = sel.value;
  });

  document.querySelectorAll('#feststellungenBody tr').forEach((tr, i) => {
    const row = s.feststellungen[i];
    tr.querySelectorAll('[data-field]').forEach((input) => {
      row[input.dataset.field] = input.value || null;
    });
    // resolve photoId -> filename for export convenience
    const photo = s.photos.find((p) => p.id === row.photoId);
    row.photoFilename = photo ? photo.filename : null;
  });
}

el('saveBtn').addEventListener('click', saveSheet);

async function saveSheet() {
  collectFormIntoState();
  const s = state.current;
  const updated = await api(`/api/sheets/${s.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      weekday: s.weekday,
      date: s.date,
      projekt: s.projekt,
      referent: s.referent,
      rundgangDurchgefuehrt: s.rundgangDurchgefuehrt,
      weitereTeilnehmer: s.weitereTeilnehmer,
      bereiche: s.bereiche,
      feststellungen: s.feststellungen,
    }),
  });
  state.current = { ...updated, photos: s.photos };
  el('saveStatus').textContent = `Gespeichert: ${new Date(updated.updatedAt).toLocaleString('de-DE')}`;
  await loadSheetList();
  renderSheetList();
}

el('deleteSheetBtn').addEventListener('click', async () => {
  if (!confirm('Diesen Tag wirklich löschen? Alle Bilder gehen verloren.')) return;
  await api(`/api/sheets/${state.current.id}`, { method: 'DELETE' });
  state.current = null;
  await loadSheetList();
  renderEditor();
});

// --- Photo upload ---

el('choosePhotosBtn').addEventListener('click', () => el('photoFolderInput').click());

el('photoFolderInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files).filter((f) => /^image\//.test(f.type));
  if (!files.length) {
    alert('Keine Bilddateien im gewählten Ordner gefunden.');
    return;
  }
  const formData = new FormData();
  files.forEach((f) => formData.append('photos', f, f.name));

  el('choosePhotosBtn').textContent = `Lade ${files.length} Bild(er) hoch...`;
  el('choosePhotosBtn').disabled = true;
  try {
    await api(`/api/sheets/${state.current.id}/photos`, { method: 'POST', body: formData });
    state.current = await api(`/api/sheets/${state.current.id}`);
    renderPhotoGallery(state.current.photos);
    renderFeststellungen(state.current.feststellungen, state.current.photos);
  } catch (err) {
    alert('Fehler beim Hochladen: ' + err.message);
  } finally {
    el('choosePhotosBtn').textContent = '📁 Bilder-Ordner wählen';
    el('choosePhotosBtn').disabled = false;
    e.target.value = '';
  }
});

// --- Export ---

el('exportHtmlBtn').addEventListener('click', async () => {
  await saveSheet();
  window.location.href = `/api/sheets/${state.current.id}/export.html`;
});

el('exportPdfBtn').addEventListener('click', async () => {
  await saveSheet();
  el('exportPdfBtn').textContent = 'Generiere PDF...';
  el('exportPdfBtn').disabled = true;
  try {
    window.location.href = `/api/sheets/${state.current.id}/export.pdf`;
  } finally {
    setTimeout(() => {
      el('exportPdfBtn').textContent = 'PDF generieren';
      el('exportPdfBtn').disabled = false;
    }, 1500);
  }
});

// --- Init ---

loadSheetList().then(() => renderEditor());
