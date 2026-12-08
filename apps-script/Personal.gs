/**
 * Health Trainer — Full de Google PERSONAL (per a l'app Android).
 * NO és el full de l'estudi: cada persona el crea al seu propi compte de Google.
 *
 * Instal·lació:
 *  1. Crea un Full de càlcul nou al teu Google Drive.
 *  2. Extensions → Apps Script → enganxa aquest fitxer i desa.
 *  3. Canvia CLAU per una paraula secreta teva (la mateixa que posaràs a l'app).
 *  4. Implementa → Nova implementació → Aplicació web · Executa com a: Jo · Accés: Qualsevol persona.
 *  5. Copia l'URL que acaba en /exec i posa-la, amb la clau, a l'app: Perfil → «Connecta el teu Full de Google».
 *
 * Pestanyes: Pes, Passos, Entrenos, Perfil (les escriu l'app) i Pla (l'escrius tu o el teu entrenador:
 * columnes data | tipus | text; l'app la mostra al Tauler).
 */
const CLAU = 'canvia-aquesta-clau';

const TABS = {
  Pes: ['data', 'pes_kg', 'greix_pct', 'cintura_cm', 'font', 'notes'],
  Passos: ['data', 'passos'],
  Entrenos: ['data', 'tipus', 'minuts', 'kcal', 'distancia_m', 'font'],
  Perfil: ['camp', 'valor'],
  Pla: ['data', 'tipus', 'text'],
};

function doGet() { return out({ ok: true, app: 'Health Trainer personal' }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const req = JSON.parse(e.postData.contents);
    if (CLAU === 'canvia-aquesta-clau' || req.key !== CLAU) return out({ ok: false, error: 'key' });
    const ss = SpreadsheetApp.getActive();
    Object.keys(TABS).forEach(n => tab(ss, n));
    if (req.action === 'sync') {
      write(ss, 'Pes', req.pes);
      write(ss, 'Passos', req.passos);
      write(ss, 'Entrenos', req.entrenos);
      write(ss, 'Perfil', req.perfil);
    }
    const pla = tab(ss, 'Pla').getDataRange().getDisplayValues().slice(1).filter(r => r.join('').trim());
    return out({ ok: true, pla: pla.map(r => r.slice(0, 3)) });
  } catch (err) {
    return out({ ok: false, error: 'server', detail: String(err) });
  } finally { try { lock.releaseLock(); } catch (x) {} }
}

function tab(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(TABS[name]); sh.setFrozenRows(1); }
  return sh;
}
function write(ss, name, rows) {
  if (!Array.isArray(rows)) return;
  const sh = tab(ss, name), w = TABS[name].length;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, w).setValues(rows.map(r => { const x = r.slice(0, w); while (x.length < w) x.push(''); return x; }));
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
