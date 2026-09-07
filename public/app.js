const state = {
  sheets: [],
  folders: [],
  current: null,
  step: 1,
  activePhotoRowIndex: null,
  draggingSheetId: null,
  moveSheetId: null,
  editFolderId: null,
};

const COLLAPSED_KEY = 'wb.collapsedFolders';

function loadCollapsed() {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function saveCollapsed(set) {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...set]));
  } catch {
    /* localStorage nicht verfügbar – Zustand gilt dann nur für diese Sitzung */
  }
}

let collapsedFolders = loadCollapsed();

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
  const [sheets, folders] = await Promise.all([api('/api/sheets'), api('/api/folders')]);
  state.sheets = sheets;
  state.folders = folders;
  renderSheetList();
}

function renderSheetList() {
  const tree = el('sheetTree');
  tree.innerHTML = '';

  const byFolder = (folderId) =>
    state.sheets
      .filter((s) => (s.folderId || null) === folderId)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  state.folders.forEach((f) => tree.appendChild(buildFolderGroup(f, byFolder(f.id))));

  const loose = byFolder(null);
  if (loose.length || state.folders.length) {
    tree.appendChild(buildFolderGroup(null, loose));
  }

  if (!state.sheets.length && !state.folders.length) {
    tree.innerHTML = '<p class="hint">Noch keine Rundgänge angelegt.</p>';
  }

  renderFolderExportCard();
}

function buildFolderGroup(folder, sheets) {
  const folderId = folder ? folder.id : null;
  const collapsed = collapsedFolders.has(folderId || '__root__');

  const group = document.createElement('div');
  group.className = 'folder-group' + (collapsed ? ' collapsed' : '');
  if (folderId) group.dataset.folderId = folderId;

  const header = document.createElement('div');
  header.className = 'folder-header';
  header.innerHTML = `
    <span class="folder-caret">${collapsed ? '▸' : '▾'}</span>
    <span class="folder-name">${folder ? '📁 ' + escapeHtml(folder.name) : '📄 Ohne Ordner'}</span>
    <span class="folder-count">${sheets.length}</span>
    ${folder ? `
      <span class="folder-actions">
        <button class="folder-action export-folder" title="Gesamt-Wochenbericht als PDF"${sheets.length ? '' : ' disabled'}>📄</button>
        <button class="folder-action rename-folder" title="Ordner umbenennen">✏️</button>
        <button class="folder-action delete-folder" title="Ordner löschen">🗑️</button>
      </span>` : ''}
  `;
  header.addEventListener('click', (e) => {
    if (e.target.closest('.folder-action')) return;
    toggleFolder(folderId);
  });
  if (folder) {
    header.querySelector('.export-folder').addEventListener('click', (e) => {
      exportFolder(folder.id, 'pdf', e.currentTarget);
    });
    header.querySelector('.rename-folder').addEventListener('click', () => openFolderModal(folder));
    header.querySelector('.delete-folder').addEventListener('click', () => deleteFolder(folder));
  }
  group.appendChild(header);

  const list = document.createElement('ul');
  list.className = 'sheet-list';
  if (!sheets.length) {
    const li = document.createElement('li');
    li.className = 'folder-empty';
    li.textContent = folder ? 'Leer – Tag hierher ziehen' : 'Alle Tage sind einsortiert';
    list.appendChild(li);
  }
  sheets.forEach((s) => list.appendChild(buildSheetItem(s)));
  group.appendChild(list);

  // Ordner als Ablageziel für Drag & Drop
  group.addEventListener('dragover', (e) => {
    if (!state.draggingSheetId) return;
    e.preventDefault();
    group.classList.add('drop-target');
  });
  group.addEventListener('dragleave', () => group.classList.remove('drop-target'));
  group.addEventListener('drop', (e) => {
    e.preventDefault();
    group.classList.remove('drop-target');
    if (state.draggingSheetId) moveSheetToFolder(state.draggingSheetId, folderId);
  });

  return group;
}

function buildSheetItem(s) {
  const li = document.createElement('li');
  li.className = state.current && state.current.id === s.id ? 'active' : '';
  li.draggable = true;
  li.dataset.sheetId = s.id;
  li.innerHTML = `
    <div class="sheet-item-row">
      <div class="sheet-item-text">
        <div>${weekdayIcon(s.weekday)} ${weekdayLabel(s.weekday)}, ${formatDate(s.date)}</div>
        <div class="sheet-meta">${escapeHtml(s.titel || s.projekt || 'Kein Projekt angegeben')}</div>
      </div>
      <button class="sheet-move-btn" title="In Ordner verschieben">📂</button>
    </div>
  `;
  li.querySelector('.sheet-move-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    openMoveModal(s.id);
  });
  li.addEventListener('click', () => selectSheet(s.id));
  li.addEventListener('dragstart', () => {
    state.draggingSheetId = s.id;
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', () => {
    state.draggingSheetId = null;
    li.classList.remove('dragging');
    document.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
  });
  return li;
}

function toggleFolder(folderId) {
  const key = folderId || '__root__';
  if (collapsedFolders.has(key)) collapsedFolders.delete(key);
  else collapsedFolders.add(key);
  saveCollapsed(collapsedFolders);
  renderSheetList();
}

// --- Ordner verwalten ---

function openFolderModal(folder) {
  state.editFolderId = folder ? folder.id : null;
  el('folderModalTitle').textContent = folder ? '✏️ Ordner umbenennen' : '📁 Neuen Ordner anlegen';
  el('folderNameInput').value = folder ? folder.name : '';
  el('folderModal').classList.remove('hidden');
  el('folderNameInput').focus();
}

el('newFolderBtn').addEventListener('click', () => openFolderModal(null));
el('cancelFolder').addEventListener('click', () => el('folderModal').classList.add('hidden'));
el('folderNameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') el('confirmFolder').click();
});

el('confirmFolder').addEventListener('click', async () => {
  const name = el('folderNameInput').value.trim();
  if (!name) {
    showToast('Bitte einen Namen eingeben.');
    return;
  }
  try {
    if (state.editFolderId) {
      await api(`/api/folders/${state.editFolderId}`, { method: 'PUT', body: JSON.stringify({ name }) });
      showToast('Ordner umbenannt ✓');
    } else {
      await api('/api/folders', { method: 'POST', body: JSON.stringify({ name }) });
      showToast('Ordner angelegt ✓');
    }
    el('folderModal').classList.add('hidden');
    await loadSheetList();
  } catch (err) {
    showToast('Fehler: ' + err.message);
  }
});

async function deleteFolder(folder) {
  const count = state.sheets.filter((s) => s.folderId === folder.id).length;
  let msg = `Ordner „${folder.name}“ löschen?`;
  if (count === 1) {
    msg += ' Der enthaltene Tag bleibt erhalten und landet unter „Ohne Ordner“.';
  } else if (count > 1) {
    msg += ` Die ${count} enthaltenen Tage bleiben erhalten und landen unter „Ohne Ordner“.`;
  }
  if (!confirm(msg)) return;
  try {
    await api(`/api/folders/${folder.id}`, { method: 'DELETE' });
    await loadSheetList();
    showToast('Ordner gelöscht ✓');
  } catch (err) {
    showToast('Fehler: ' + err.message);
  }
}

// --- Bericht verschieben ---

function openMoveModal(sheetId) {
  state.moveSheetId = sheetId;
  const sheet = state.sheets.find((s) => s.id === sheetId);
  const currentFolderId = sheet ? sheet.folderId || null : null;
  const targets = [{ id: null, name: '📄 Ohne Ordner' }, ...state.folders.map((f) => ({ id: f.id, name: '📁 ' + f.name }))];

  const list = el('moveFolderList');
  list.innerHTML = '';
  targets.forEach((t) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'move-folder-btn' + (t.id === currentFolderId ? ' selected' : '');
    btn.textContent = t.name + (t.id === currentFolderId ? '  ✓' : '');
    btn.addEventListener('click', async () => {
      el('moveModal').classList.add('hidden');
      await moveSheetToFolder(sheetId, t.id);
    });
    list.appendChild(btn);
  });

  if (!state.folders.length) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Noch keine Ordner vorhanden – lege links zuerst einen Ordner an.';
    list.appendChild(hint);
  }

  el('moveModal').classList.remove('hidden');
}

el('cancelMove').addEventListener('click', () => el('moveModal').classList.add('hidden'));

async function moveSheetToFolder(sheetId, folderId) {
  const sheet = state.sheets.find((s) => s.id === sheetId);
  if (sheet && (sheet.folderId || null) === (folderId || null)) return;
  try {
    await api(`/api/sheets/${sheetId}/folder`, {
      method: 'PUT',
      body: JSON.stringify({ folderId: folderId || null }),
    });
    if (state.current && state.current.id === sheetId) state.current.folderId = folderId || null;
    await loadSheetList();
    const target = folderId ? state.folders.find((f) => f.id === folderId) : null;
    showToast(target ? `Verschoben nach „${target.name}“ ✓` : 'Aus dem Ordner entfernt ✓');
  } catch (err) {
    showToast('Verschieben fehlgeschlagen: ' + err.message);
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
  const select = el('new_folder');
  select.innerHTML =
    '<option value="">📄 Ohne Ordner</option>' +
    state.folders.map((f) => `<option value="${f.id}">📁 ${escapeHtml(f.name)}</option>`).join('');
  select.value = (state.current && state.current.folderId) || '';
  el('newSheetModal').classList.remove('hidden');
});

el('cancelNewSheet').addEventListener('click', () => {
  el('newSheetModal').classList.add('hidden');
});

el('confirmNewSheet').addEventListener('click', async () => {
  const payload = {
    weekday: el('new_weekday').value,
    date: el('new_date').value,
    folderId: el('new_folder').value || null,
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
  el('f_titel').value = s.titel || '';
  el('f_projekt').value = s.projekt || '';
  el('f_referent').value = s.referent || '';
  el('f_teilnehmer').value = s.weitereTeilnehmer || '';
  setToggleValue('rundgang_toggle', s.rundgangDurchgefuehrt);

  renderBereiche(s.bereiche);
  renderPhotoGallery(s.photos);
  renderFeststellungen(s.feststellungen, s.photos);
  renderFolderExportCard();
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
      <img src="/api/sheets/${state.current.id}/photos/${p.filename}?thumb=1" alt="${escapeHtml(p.originalName)}">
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
    ? `<img src="/api/sheets/${state.current.id}/photos/${photo.filename}?thumb=1" alt="Beweisfoto">`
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
      .map((p) => `<img src="/api/sheets/${state.current.id}/photos/${p.filename}?thumb=1" data-photo-id="${p.id}" class="${p.id === currentPhotoId ? 'selected' : ''}" alt="${escapeHtml(p.originalName)}">`)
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

['f_weekday', 'f_date', 'f_titel', 'f_projekt', 'f_referent', 'f_teilnehmer'].forEach((id) => {
  el(id).addEventListener('input', scheduleAutosave);
  el(id).addEventListener('change', scheduleAutosave);
});

async function saveSheet() {
  const s = state.current;
  if (!s) return;
  s.weekday = el('f_weekday').value;
  s.date = el('f_date').value;
  s.titel = el('f_titel').value;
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
        titel: s.titel,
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

// Zeigt in Schritt 5 den Gesamtbericht an, sofern der Tag in einem Ordner liegt.
function renderFolderExportCard() {
  const card = el('folderExportCard');
  const folderId = state.current && state.current.folderId;
  const folder = folderId ? state.folders.find((f) => f.id === folderId) : null;
  if (!folder) {
    card.classList.add('hidden');
    return;
  }
  const count = state.sheets.filter((s) => s.folderId === folder.id).length;
  el('folderExportHint').textContent =
    `Fasst alle ${count} ${count === 1 ? 'Tag' : 'Tage'} aus dem Ordner „${folder.name}“ ` +
    'zu einem Dokument zusammen: Deckblatt mit Übersicht, danach jedes Tagesblatt auf eigener Seite.';
  card.classList.remove('hidden');
  card.dataset.folderId = folder.id;
}

// Download anstossen und den Button kurz als "arbeitet" markieren.
function startDownload(url, btn, busyLabel) {
  if (!btn) {
    window.location.href = url;
    return;
  }
  const original = btn.textContent;
  btn.textContent = busyLabel;
  btn.disabled = true;
  window.location.href = url;
  setTimeout(() => {
    btn.textContent = original;
    btn.disabled = false;
  }, 2500);
}

async function exportFolder(folderId, format, btn) {
  const folder = state.folders.find((f) => f.id === folderId);
  if (!folder) return;
  const count = state.sheets.filter((s) => s.folderId === folderId).length;
  if (!count) {
    showToast('Dieser Ordner enthält noch keine Tage.');
    return;
  }
  // Offene Eingaben des gerade geoeffneten Tages zuerst sichern.
  if (state.current) await saveSheet();
  startDownload(
    `/api/folders/${folderId}/export.${format}`,
    btn,
    format === 'pdf' ? '⏳ PDF...' : '⏳ HTML...',
  );
  showToast(
    format === 'pdf'
      ? `Gesamtbericht „${folder.name}“ (${count} Tage) wird erstellt...`
      : `Gesamtbericht „${folder.name}“ wird heruntergeladen ✓`,
  );
}

el('exportFolderPdfBtn').addEventListener('click', (e) => {
  exportFolder(el('folderExportCard').dataset.folderId, 'pdf', e.currentTarget);
});

el('exportFolderHtmlBtn').addEventListener('click', (e) => {
  exportFolder(el('folderExportCard').dataset.folderId, 'html', e.currentTarget);
});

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

// --- Datenexport als ZIP (Stammdaten + Originalfotos, importierbar in cflux) ---

async function exportData(query, btn, label) {
  // Offene Eingaben zuerst sichern, sonst fehlen sie im Archiv.
  if (state.current) await saveSheet();
  startDownload(`/api/export.zip${query}`, btn, '⏳ Archiv wird gepackt...');
  showToast(`${label} wird heruntergeladen ✓`);
}

el('exportAllBtn').addEventListener('click', (e) => {
  exportData('', e.currentTarget, 'Datenexport');
});

el('exportSheetZipBtn').addEventListener('click', (e) => {
  if (!state.current) return;
  exportData(`?sheetId=${state.current.id}`, e.currentTarget, 'Datenexport dieses Tages');
});

el('exportFolderZipBtn').addEventListener('click', (e) => {
  const folderId = el('folderExportCard').dataset.folderId;
  if (!folderId) return;
  const folder = state.folders.find((f) => f.id === folderId);
  exportData(`?folderId=${folderId}`, e.currentTarget, `Datenexport „${folder ? folder.name : 'Ordner'}“`);
});

// --- Init ---

loadSheetList().then(() => renderEditor());
