/* =========================================================
   Health Trainer · capa nativa Android (només a l'app, no a la web)
   - Llegeix pes, % de greix, passes i entrenaments de Health Connect
     (on hi escriuen les bàscules i apps com Fitdays, Samsung Health, etc.).
   - Opcional: envia un resum al Full de Google de l'usuari (el seu propi
     Apps Script, apps-script/Personal.gs) i en llegeix el pla de la pestanya «Pla».
   Les dades no surten del mòbil si l'usuari no connecta el seu Full.
   ========================================================= */
(function () {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  const reg = (window.capacitorExports && window.capacitorExports.registerPlugin) || cap.registerPlugin;
  const Health = reg('Health');
  const App = reg('App');

  const READ = ['weight', 'bodyFat', 'steps', 'workouts'];
  const H = () => { const s = S(); if (!s.hc) s.hc = { lastSync: null, authorized: false, steps: {}, workouts: [], sheet: { url: '', key: '' }, pla: null }; if (!s.hc.sheet) s.hc.sheet = { url: '', key: '' }; return s.hc; };
  const local = iso => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const st = { busy: false, msg: '', avail: null };

  /* ---------- Health Connect ---------- */
  async function ensureAuth(ask) {
    const a = await Health.isAvailable();
    st.avail = a.available;
    if (!a.available) { st.msg = 'Health Connect no està disponible en aquest mòbil. Instal·la «Health Connect» de Google Play.'; return false; }
    const opts = { read: READ, requestHistoryAccess: true };
    let r = await Health.checkAuthorization(opts);
    if (!r.readAuthorized.includes('weight') && ask) r = await Health.requestAuthorization(opts);
    H().authorized = r.readAuthorized.includes('weight');
    if (!H().authorized) st.msg = 'Cal donar permís per llegir el pes a Health Connect.';
    return H().authorized;
  }

  async function syncHC(ask) {
    if (st.busy) return; st.busy = true; st.msg = 'Llegint Health Connect…'; rerender();
    try {
      if (!(await ensureAuth(ask))) return;
      const h = H(), now = new Date();
      const from = h.lastSync ? new Date(Date.parse(h.lastSync) - 3 * 86400000) : new Date(now - 365 * 86400000);
      const range = { startDate: from.toISOString(), endDate: now.toISOString() };

      // Pes i % de greix: ens quedem amb l'última mesura de cada dia
      const byDay = {};
      const w = await Health.readSamples({ dataType: 'weight', ...range, limit: 5000 }).catch(() => ({ samples: [] }));
      for (const x of w.samples) { const d = local(x.startDate); if (!byDay[d] || x.startDate > byDay[d].t) byDay[d] = { t: x.startDate, pes: x.value, fat: byDay[d]?.fat }; }
      const f = await Health.readSamples({ dataType: 'bodyFat', ...range, limit: 5000 }).catch(() => ({ samples: [] }));
      for (const x of f.samples) { const d = local(x.startDate); if (byDay[d]) byDay[d].fat = x.value; }
      let added = 0, updated = 0;
      for (const [date, v] of Object.entries(byDay)) {
        const pes = +(+v.pes).toFixed(1), greix_hc = v.fat != null ? +(+v.fat).toFixed(1) : null;
        const same = S().entries.find(e => e.date === date);
        if (!same) { S().entries.push({ id: uid(), date, pes, cintura: null, sens: null, obs: '', src: 'hc', greix_hc }); added++; }
        else if (same.src === 'hc') { if (same.pes !== pes || same.greix_hc !== greix_hc) { Object.assign(same, { pes, greix_hc }); updated++; } }
        else if (greix_hc != null && same.greix_hc == null) { same.greix_hc = greix_hc; updated++; } // el registre manual mana
      }

      // Passes per dia
      const ag = await Health.queryAggregated({ dataType: 'steps', ...range, bucket: 'day', aggregation: 'sum' }).catch(() => null);
      if (ag && ag.samples) for (const s of ag.samples) h.steps[local(s.startDate)] = Math.round(s.value);
      const cut = local(new Date(now - 120 * 86400000).toISOString());
      for (const d of Object.keys(h.steps)) if (d < cut) delete h.steps[d];

      // Entrenaments
      const wo = await Health.queryWorkouts({ ...range, limit: 500 }).catch(() => ({ workouts: [] }));
      const seen = new Set(h.workouts.map(x => x.id));
      for (const x of wo.workouts || []) {
        const id = x.platformId || x.startDate;
        if (seen.has(id)) continue;
        h.workouts.push({ id, date: local(x.startDate), start: x.startDate, tipus: x.workoutType, min: Math.round((x.duration || 0) / 60), kcal: x.totalEnergyBurned ? Math.round(x.totalEnergyBurned) : null, dist: x.totalDistance ? Math.round(x.totalDistance) : null, font: x.sourceName || '' });
      }
      h.workouts = h.workouts.filter(x => x.date >= cut).sort((a, b) => a.start < b.start ? -1 : 1);

      h.lastSync = now.toISOString();
      st.msg = added || updated ? `Health Connect: ${added} pesos nous${updated ? `, ${updated} actualitzats` : ''}.` : 'Health Connect: tot al dia.';
      Store.save();
      if (added || updated) toast(st.msg);
      pushSheet();
    } catch (e) { st.msg = 'No s\'ha pogut llegir Health Connect: ' + (e && e.message || e); }
    finally { st.busy = false; rerender(); }
  }

  /* ---------- Full de Google propi (opcional) ---------- */
  function payload() {
    const h = H();
    const pes = sortedEntries().map(e => [e.date, e.pes, e.greix_hc ?? '', e.cintura ?? '', e.src === 'hc' ? 'Health Connect' : 'Manual', e.obs || '']);
    const passos = Object.keys(h.steps).sort().map(d => [d, h.steps[d]]);
    const entrenos = h.workouts.map(x => [x.date, x.tipus, x.min, x.kcal ?? '', x.dist ?? '', x.font]);
    const p = S().profile || {};
    const perfil = [['pes_objectiu', p.pes_objectiu ?? ''], ['data_objectiu', p.data_objectiu ?? ''], ['pes_inicial', p.pes_inicial ?? ''], ['data_inicial', p.data_inicial ?? ''], ['alcada_cm', p.alcada ?? ''], ['actualitzat', new Date().toISOString()]];
    return { key: h.sheet.key, pes, passos, entrenos, perfil };
  }
  let pushing = null;
  async function pushSheet(manual) {
    const sh = H().sheet; if (!sh.url || !sh.key) return;
    if (pushing) return pushing;
    pushing = (async () => {
      try {
        const r = await fetch(sh.url, { method: 'POST', body: JSON.stringify({ action: 'sync', ...payload() }) }).then(r => r.json());
        if (!r.ok) throw new Error(r.error === 'key' ? 'clau incorrecta' : r.error || 'error');
        if (r.pla) H().pla = { rows: r.pla, at: new Date().toISOString() };
        sh.lastPush = new Date().toISOString(); sh.err = ''; Store.save();
        if (manual) toast('Dades enviades al teu Full de Google');
      } catch (e) { sh.err = String(e && e.message || e); if (manual) toast('No s\'ha pogut connectar amb el Full: ' + sh.err); }
      finally { pushing = null; rerender(); }
    })();
    return pushing;
  }

  /* ---------- Interfície ---------- */
  let rendering = false;
  function rerender() { if (rendering) return; rendering = true; try { render(); } finally { rendering = false; } }
  const ago = iso => iso ? new Date(iso).toLocaleString('ca-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'mai';

  function hcPanel() {
    const h = H();
    const days = Object.keys(h.steps).sort().slice(-7);
    const avg = days.length ? Math.round(days.reduce((a, d) => a + h.steps[d], 0) / days.length) : null;
    const wk = h.workouts.filter(x => x.date >= addDays(todayStr(), -6));
    return `<div class="panel" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
      <div><h3 style="font-size:18px;margin-bottom:4px">Health Connect</h3><p class="small muted" style="margin:0">${esc(st.msg || (h.authorized ? 'Pes, % de greix, passes i entrenaments de la bàscula i altres apps.' : 'Connecta-ho per importar el pes de la bàscula automàticament.'))}<br>Última lectura: ${ago(h.lastSync)}</p></div>
      <button class="btn sm" data-act="hc-sync" ${st.busy ? 'disabled' : ''}>${h.authorized ? 'Sincronitza ara' : 'Connecta Health Connect'}</button></div>
      ${h.authorized ? `<div class="grid g3" style="margin-top:12px">
        <div class="ins"><div class="l">Passes (mitjana 7 dies)</div><div class="v num">${avg != null ? n(avg, 0) : '—'}</div><div class="s">Objectiu 8.000–10.000</div></div>
        <div class="ins"><div class="l">Entrenaments (7 dies)</div><div class="v num">${wk.length}</div><div class="s">${wk.reduce((a, x) => a + x.min, 0)} min</div></div>
        <div class="ins"><div class="l">% greix (bàscula)</div><div class="v num">${(() => { const e = sortedEntries().filter(x => x.greix_hc != null).pop(); return e ? n(e.greix_hc) + ' %' : '—'; })()}</div><div class="s">Bioimpedància</div></div></div>` : ''}</div>`;
  }
  function plaPanel() {
    const p = H().pla; if (!p || !p.rows || !p.rows.length) return '';
    return `<div class="panel" style="margin-bottom:16px;border-left:4px solid #3F8F5C"><h3 style="font-size:18px;margin-bottom:8px">El teu pla</h3>
      ${p.rows.map(r => `<div style="margin:6px 0"><b>${esc(r[0] || '')}</b>${r[1] ? ` · <span class="muted">${esc(r[1])}</span>` : ''}<div>${esc(r[2] || '')}</div></div>`).join('')}
      <p class="small faint" style="margin:8px 0 0">Actualitzat ${ago(p.at)} des del teu Full de Google.</p></div>`;
  }
  function sheetPanel() {
    const sh = H().sheet;
    return `<div class="panel" style="margin-top:16px"><h3 style="font-size:18px;margin-bottom:6px">Connecta el teu Full de Google</h3>
      <p class="small muted" style="margin:0 0 12px">Opcional. Envia el pes, les passes i els entrenaments a un Full de Google teu, i hi llegeix el pla de la pestanya «Pla». Les dades van directament al teu compte de Google; ningú més no les rep.</p>
      <label class="small muted">URL de l'Apps Script (acaba en /exec)</label><input id="hcurl" class="txt" style="margin:6px 0 10px;width:100%" value="${esc(sh.url)}" placeholder="https://script.google.com/macros/s/…/exec">
      <label class="small muted">Clau</label><input id="hckey" class="txt" style="margin:6px 0 12px;width:100%;max-width:280px" value="${esc(sh.key)}" autocomplete="off">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn sm" data-act="hc-sheet-save">Desa i envia</button>
      <span class="small ${sh.err ? '' : 'muted'}" style="${sh.err ? 'color:#9A3412' : ''}">${sh.err ? 'Error: ' + esc(sh.err) : sh.lastPush ? 'Últim enviament: ' + ago(sh.lastPush) : ''}</span></div></div>`;
  }

  const _track = window.trackHTML, _dash = window.dashHTML, _prof = window.profileHTML;
  window.trackHTML = function () { return hcPanel() + _track.apply(this, arguments); };
  window.dashHTML = function () { const h = _dash.apply(this, arguments); return S().profile ? plaPanel() + h : h; };
  window.profileHTML = function () { return _prof.apply(this, arguments) + sheetPanel(); };

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'hc-sync') syncHC(true);
    if (a === 'hc-sheet-save') {
      const sh = H().sheet; sh.url = ($('#hcurl')?.value || '').trim(); sh.key = ($('#hckey')?.value || '').trim(); sh.err = '';
      Store.save();
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(sh.url)) { sh.err = 'la URL ha de ser d\'Apps Script i acabar en /exec'; rerender(); return; }
      pushSheet(true);
    }
  });

  // Sincronitza en obrir l'app i cada cop que torna al primer pla (sense demanar permisos si no els té)
  const auto = () => { if (H().authorized) syncHC(false); else pushSheet(); };
  if (App && App.addListener) App.addListener('appStateChange', s => { if (s.isActive) auto(); });
  rerender();
  setTimeout(auto, 800);
})();
