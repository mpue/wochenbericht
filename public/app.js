const state = {
  sheets: [],
  current: null,
  step: 1,
  activePhotoRowIndex: null,
};

const el = (id) => document.getElementById(id);

const STEPS = [
  { n: 1, label: '1. Wer & Wo' },
  { n: 2, label: '2. Rundgang' },
  { n: 3, label: '3. Fotos' },
  { n: 4, label: '4. Auffälligkeiten' },
  { n: 5, label: '5. Fertig' },
];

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

const AMPEL = [
  { value: 'Grün', cls: 'status-io' },
  { value: 'Gelb', cls: 'status-abweichung' },
  { value: 'Rot', cls: 'status-geprueft' },
];

const STATUS_OPTIONS = ['', 'Offen', 'In Bearbeitung', 'Erledigt'];
const BEREICH_STATUS = [
  { value: 'i.O.', label: '✅ i.O.', cls: 'status-io' },
  { value: 'Abweichung', label: '⚠️ Abweichung', cls: 'status-abweichung' },
  { value: 'nicht geprüft', label: '❔ nicht geprüft', cls: 'status-geprueft' },
];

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

function showToast(message) {
  const toast = el('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.add('hidden'), 2200);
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
    li.innerHTML = `<div>${weekdayIcon(s.weekday)} ${weekdayLabel(s.weekday)}, ${formatDate(s.date)}</div>
                    <div class="sheet-meta">${escapeHtml(s.projekt || 'Kein Projekt angegeben')}</div>`;
    li.addEventListener('click', () => selectSheet(s.id));
    list.appendChild(li);
  }
}

function weekdayIcon() { return '📅'; }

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

function truncate(str, n) {
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
}

// --- New sheet modal ---

el('newSheetBtn').addEventListener('click', () => {
  el('new_weekday').value = 'Mo';
  el('new_date').value = new Date().toISOString().slice(0, 10);
  el('newSheetModal').classList.remove('hidden');
});

el('cancelNewSheet').addEventListener('click', () => {
  el('newSheetModal').classList.add('hidden');
});

el('confirmNewSheet').addEventListener('click', async () => {
  const payload = {
    weekday: el('new_weekday').value,
    date: el('new_date').value,
  };
  if (!payload.date) {
    showToast('Bitte ein Datum wählen.');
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
  state.step = 1;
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

  el('f_weekday').value = s.weekday;
  el('f_date').value = s.date;
  el('f_projekt').value = s.projekt || '';
  el('f_referent').value = s.referent || '';
  el('f_teilnehmer').value = s.weitereTeilnehmer || '';
  setToggleValue('rundgang_toggle', s.rundgangDurchgefuehrt);

  renderBereiche(s.bereiche);
  renderPhotoGallery(s.photos);
  renderFeststellungen(s.feststellungen, s.photos);
  renderStepper();
  showStep(state.step);
  setAutosaveStatus('saved');
}

function setToggleValue(groupId, value) {
  const group = el(groupId);
  group.querySelectorAll('.toggle-btn').forEach((btn) => {
    btn.classList.remove('selected-ja', 'selected-nein');
    if (btn.dataset.value === value) {
      btn.classList.add(value === 'Ja' ? 'selected-ja' : 'selected-nein');
    }
  });
}

el('rundgang_toggle').addEventListener('click', (e) => {
  const btn = e.target.closest('.toggle-btn');
  if (!btn) return;
  const current = btn.classList.contains('selected-ja') || btn.classList.contains('selected-nein');
  setToggleValue('rundgang_toggle', current ? '' : btn.dataset.value);
  scheduleAutosave();
});

// --- Stepper ---

function renderStepper() {
  const stepper = el('stepper');
  stepper.innerHTML = '';
  STEPS.forEach((st) => {
    const div = document.createElement('div');
    div.className = 'step-dot' + (st.n === state.step ? ' active' : st.n < state.step ? ' done' : '');
    div.textContent = st.label;
    div.addEventListener('click', () => showStep(st.n));
    stepper.appendChild(div);
  });
}

function showStep(n) {
  state.step = n;
  document.querySelectorAll('.step').forEach((sec) => {
    sec.classList.toggle('active', Number(sec.dataset.step) === n);
  });
  renderStepper();
  el('prevStepBtn').style.visibility = n === 1 ? 'hidden' : 'visible';
  el('nextStepBtn').textContent = n === STEPS.length ? 'Fertig ✅' : 'Weiter ➡️';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

el('prevStepBtn').addEventListener('click', () => showStep(Math.max(1, state.step - 1)));
el('nextStepBtn').addEventListener('click', () => {
  if (state.step < STEPS.length) showStep(state.step + 1);
});

// --- Bereiche (Step 2) ---

function renderBereiche(bereiche) {
  const list = el('bereicheList');
  list.innerHTML = '';
  bereiche.forEach((b, i) => {
    const card = document.createElement('div');
    card.className = 'bereich-card';
    card.innerHTML = `
      <div class="bereich-name">${escapeHtml(b.name)}</div>
      <div class="status-group" data-index="${i}">
        ${BEREICH_STATUS.map((opt) => `
          <button type="button" class="status-btn ${opt.cls} ${b.status === opt.value ? 'selected' : ''}" data-value="${opt.value}">${opt.label}</button>
        `).join('')}
      </div>
    `;
    card.querySelector('.status-group').addEventListener('click', (e) => {
      const btn = e.target.closest('.status-btn');
      if (!btn) return;
      const idx = i;
      const isSelected = btn.classList.contains('selected');
      state.current.bereiche[idx].status = isSelected ? '' : btn.dataset.value;
      renderBereiche(state.current.bereiche);
      scheduleAutosave();
    });
    list.appendChild(card);
  });
}

// --- Photos (Step 3) ---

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
      <div title="${escapeHtml(p.originalName)}">${escapeHtml(truncate(p.originalName, 16))}</div>
      <button data-photo-id="${p.id}">🗑️ entfernen</button>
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

el('choosePhotosBtn').addEventListener('click', () => el('photoFolderInput').click());

el('photoFolderInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files).filter((f) => /^image\//.test(f.type));
  if (!files.length) {
    showToast('Keine Bilddateien im gewählten Ordner gefunden.');
    return;
  }
  const formData = new FormData();
  files.forEach((f) => formData.append('photos', f, f.name));

  const btn = el('choosePhotosBtn');
  const originalLabel = btn.textContent;
  btn.textContent = `⏳ Lade ${files.length} Bild(er) hoch...`;
  btn.disabled = true;
  try {
    await api(`/api/sheets/${state.current.id}/photos`, { method: 'POST', body: formData });
    state.current = await api(`/api/sheets/${state.current.id}`);
    renderPhotoGallery(state.current.photos);
    renderFeststellungen(state.current.feststellungen, state.current.photos);
    showToast(`${files.length} Foto(s) hinzugefügt ✓`);
  } catch (err) {
    showToast('Fehler beim Hochladen: ' + err.message);
  } finally {
    btn.textContent = originalLabel;
    btn.disabled = false;
    e.target.value = '';
  }
});

// --- Feststellungen (Step 4) ---

function renderFeststellungen(rows, photos) {
  const list = el('feststellungenList');
  list.innerHTML = '';
  if (!rows.length) {
    list.innerHTML = '<p class="hint">Noch keine Feststellungen erfasst. Falls alles in Ordnung war, kannst du direkt weiter zu Schritt 5.</p>';
    return;
  }
  rows.forEach((row, i) => {
    list.appendChild(buildFeststellungCard(row, i, photos));
  });
}

function buildFeststellungCard(row, index, photos) {
  const card = document.createElement('div');
  card.className = 'feststellung-card';
  card.dataset.index = index;

  const photo = (photos || []).find((p) => p.id === row.photoId);
  const photoHtml = photo
    ? `<img src="/api/sheets/${state.current.id}/photos/${photo.filename}" alt="Beweisfoto">`
    : `<div class="photo-placeholder">📷</div>`;

  card.innerHTML = `
    <div class="feststellung-card-header">
      <span class="badge">${index + 1}</span>
      <button class="btn btn-text btn-danger remove-row">🗑️ entfernen</button>
    </div>
    <div class="feststellung-fields">
      <label class="span-2">Was ist aufgefallen?
        <input type="text" data-field="feststellung" class="big-input yellow" value="${escapeHtml(row.feststellung || '')}" placeholder="z.B. Kabel lag offen auf dem Boden">
      </label>
      <label>Bereich
        <input type="text" data-field="bereich" class="big-input yellow" value="${escapeHtml(row.bereich || '')}" placeholder="z.B. Elektrosicherheit">
      </label>
      <label>Kategorie
        <select data-field="klassifizierung" class="big-input yellow">
          ${KLASSIFIZIERUNGEN.map((k) => `<option value="${escapeHtml(k)}" ${row.klassifizierung === k ? 'selected' : ''}>${escapeHtml(k) || 'Bitte wählen'}</option>`).join('')}
        </select>
      </label>
      <label class="span-2">Ampel
        <div class="toggle-group ampel-toggle">
          ${AMPEL.map((a) => `<button type="button" class="status-btn ${a.cls} ${row.ampel === a.value ? 'selected' : ''}" data-value="${a.value}">${a.value}</button>`).join('')}
        </div>
      </label>
      <label class="span-2">Massnahme
        <input type="text" data-field="massnahme" class="big-input yellow" value="${escapeHtml(row.massnahme || '')}" placeholder="Was wurde unternommen?">
      </label>
      <label>Verantwortlich
        <input type="text" data-field="verantwortlich" class="big-input yellow" value="${escapeHtml(row.verantwortlich || '')}">
      </label>
      <label>Termin
        <input type="date" data-field="termin" class="big-input yellow" value="${row.termin || ''}">
      </label>
      <label>Status
        <select data-field="status" class="big-input yellow">
          ${STATUS_OPTIONS.map((s) => `<option value="${s}" ${row.status === s ? 'selected' : ''}>${s || 'Bitte wählen'}</option>`).join('')}
        </select>
      </label>
      <label>Erledigt am
        <input type="date" data-field="erledigtAm" class="big-input yellow" value="${row.erledigtAm || ''}">
      </label>
    </div>
    <div class="feststellung-photo-area">
      ${photoHtml}
      <button class="btn btn-secondary choose-photo-btn">📷 Foto zuordnen</button>
    </div>
  `;

  card.querySelectorAll('[data-field]').forEach((input) => {
    input.addEventListener('change', () => {
      state.current.feststellungen[index][input.dataset.field] = input.value || null;
      scheduleAutosave();
    });
  });

  card.querySelector('.ampel-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.status-btn');
    if (!btn) return;
    const isSelected = btn.classList.contains('selected');
    state.current.feststellungen[index].ampel = isSelected ? '' : btn.dataset.value;
    renderFeststellungen(state.current.feststellungen, state.current.photos);
    scheduleAutosave();
  });

  card.querySelector('.remove-row').addEventListener('click', () => {
    state.current.feststellungen.splice(index, 1);
    renderFeststellungen(state.current.feststellungen, state.current.photos);
    scheduleAutosave();
  });

  card.querySelector('.choose-photo-btn').addEventListener('click', () => {
    openPhotoPicker(index);
  });

  return card;
}

el('addRowBtn').addEventListener('click', () => {
  if (state.current.feststellungen.length >= 20) {
    showToast('Maximal 20 Feststellungen pro Tag.');
    return;
  }
  state.current.feststellungen.push({
    feststellung: '', bereich: '', klassifizierung: '', ampel: '', stopp: '',
    massnahme: '', verantwortlich: '', termin: '', status: '', erledigtAm: '',
    enablon: '', photoId: null,
  });
  renderFeststellungen(state.current.feststellungen, state.current.photos);
  scheduleAutosave();
});

// --- Photo picker modal ---

function openPhotoPicker(rowIndex) {
  state.activePhotoRowIndex = rowIndex;
  const grid = el('photoPickerGrid');
  const photos = state.current.photos || [];
  if (!photos.length) {
    grid.innerHTML = '<p class="hint">Noch keine Fotos hochgeladen. Geh zu Schritt 3, um Fotos hinzuzufügen.</p>';
  } else {
    const currentPhotoId = state.current.feststellungen[rowIndex].photoId;
    grid.innerHTML = photos
      .map((p) => `<img src="/api/sheets/${state.current.id}/photos/${p.filename}" data-photo-id="${p.id}" class="${p.id === currentPhotoId ? 'selected' : ''}" alt="${escapeHtml(p.originalName)}">`)
      .join('');
    grid.querySelectorAll('img').forEach((img) => {
      img.addEventListener('click', () => {
        assignPhotoToRow(rowIndex, img.dataset.photoId);
        el('photoPickerModal').classList.add('hidden');
      });
    });
  }
  el('photoPickerModal').classList.remove('hidden');
}

function assignPhotoToRow(rowIndex, photoId) {
  const row = state.current.feststellungen[rowIndex];
  row.photoId = photoId || null;
  const photo = (state.current.photos || []).find((p) => p.id === photoId);
  row.photoFilename = photo ? photo.filename : null;
  renderFeststellungen(state.current.feststellungen, state.current.photos);
  scheduleAutosave();
}

el('photoPickerNone').addEventListener('click', () => {
  assignPhotoToRow(state.activePhotoRowIndex, null);
  el('photoPickerModal').classList.add('hidden');
});

el('photoPickerClose').addEventListener('click', () => {
  el('photoPickerModal').classList.add('hidden');
});

// --- Autosave ---

let autosaveTimer = null;

function setAutosaveStatus(status) {
  const elStatus = el('autosaveStatus');
  if (status === 'saving') {
    elStatus.textContent = '⏳ Speichert...';
    elStatus.classList.add('saving');
  } else if (status === 'saved') {
    elStatus.textContent = '✓ Gespeichert';
    elStatus.classList.remove('saving');
  } else if (status === 'error') {
    elStatus.textContent = '⚠️ Speichern fehlgeschlagen';
    elStatus.classList.remove('saving');
  }
}

function scheduleAutosave() {
  setAutosaveStatus('saving');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveSheet, 700);
}

['f_weekday', 'f_date', 'f_projekt', 'f_referent', 'f_teilnehmer'].forEach((id) => {
  el(id).addEventListener('input', scheduleAutosave);
  el(id).addEventListener('change', scheduleAutosave);
});

async function saveSheet() {
  const s = state.current;
  if (!s) return;
  s.weekday = el('f_weekday').value;
  s.date = el('f_date').value;
  s.projekt = el('f_projekt').value;
  s.referent = el('f_referent').value;
  s.weitereTeilnehmer = el('f_teilnehmer').value;
  s.rundgangDurchgefuehrt = document.querySelector('#rundgang_toggle .selected-ja, #rundgang_toggle .selected-nein')?.dataset.value || '';

  try {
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
    setAutosaveStatus('saved');
    await loadSheetList();
  } catch (err) {
    setAutosaveStatus('error');
  }
}

el('deleteSheetBtn').addEventListener('click', async () => {
  if (!confirm('Diesen Tag wirklich löschen? Alle Angaben und Fotos gehen dabei verloren.')) return;
  await api(`/api/sheets/${state.current.id}`, { method: 'DELETE' });
  state.current = null;
  await loadSheetList();
  renderEditor();
});

// --- Export ---

el('exportHtmlBtn').addEventListener('click', async () => {
  await saveSheet();
  window.location.href = `/api/sheets/${state.current.id}/export.html`;
  showToast('Download gestartet ✓');
});

el('exportPdfBtn').addEventListener('click', async () => {
  await saveSheet();
  const btn = el('exportPdfBtn');
  const original = btn.textContent;
  btn.textContent = '⏳ PDF wird erstellt...';
  btn.disabled = true;
  try {
    window.location.href = `/api/sheets/${state.current.id}/export.pdf`;
    showToast('PDF wird heruntergeladen ✓');
  } finally {
    setTimeout(() => {
      btn.textContent = original;
      btn.disabled = false;
    }, 1500);
  }
});

// --- Init ---

loadSheetList().then(() => renderEditor());
