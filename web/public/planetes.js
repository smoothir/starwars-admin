// Page « Planètes » : secteurs, systèmes stellaires et planètes.
// Hiérarchie : Secteur → Système stellaire → Planète.
// Utilise les fonctions globales de app.js : apiFetch, escapeHtml, escapeAttr, jsAttr, toast, confirmerAction.

const planState = {
  tab: 'planetes',
  data: { sectors: [], systems: [], planets: [], factions: [] },
  personnages: null,
  objets: [],
  resources: [], // ressources en cours d'édition dans le formulaire d'une planète
};

async function planApi(url, method = 'GET', body) {
  const options = { method, headers: {} };
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  const res = await apiFetch(url, options);
  let payload = null;
  try { payload = await res.json(); } catch { /* corps vide */ }
  if (!res.ok) throw new Error(payload?.error || `Erreur ${res.status}`);
  return payload;
}

const planNum = (n) => Number(n || 0).toLocaleString('fr-FR');
const planFaction = (key) => planState.data.factions.find(f => f.key === key)?.label || key || '';
const planItem = (id) => planState.objets.find(o => o.id === id);

async function chargerPlanetesPage() {
  const contenu = document.getElementById('contenu');
  contenu.innerHTML = '<div class="squelette"></div><div class="squelette"></div><div class="squelette"></div>';
  try {
    const [data, objets] = await Promise.all([
      planApi('/api/planetes'),
      planState.objets.length ? Promise.resolve(planState.objets) : planApi('/api/planetes/objets').catch(() => []),
    ]);
    planState.data = data;
    planState.objets = objets;
    majCompteur('planetes', data.planets.length);
    planRender();
  } catch (err) {
    contenu.innerHTML = `<div class="etat-vide"><p>Impossible de charger les planètes.</p><span class="etat-vide-sub">${escapeHtml(err.message)}</span></div>`;
  }
}

function planChangerOnglet(tab) { planState.tab = tab; planRender(); }

function planRender() {
  const { sectors, systems, planets } = planState.data;
  const tabs = [['planetes', '🪐 Planètes', planets.length], ['systemes', '⭐ Systèmes stellaires', systems.length], ['secteurs', '🌌 Secteurs', sectors.length]];
  const label = { planetes: 'Nouvelle planète', systemes: 'Nouveau système stellaire', secteurs: 'Nouveau secteur' }[planState.tab];
  const open = { planetes: 'planOuvrirPlanete()', systemes: 'planOuvrirSysteme()', secteurs: 'planOuvrirSecteur()' }[planState.tab];
  const list = { planetes: planPlanetesHTML, systemes: planSystemesHTML, secteurs: planSecteursHTML }[planState.tab]();
  document.getElementById('contenu').innerHTML = `
    <div class="production-intro"><span class="production-intro-icon">🪐</span><div><strong>Secteur → Système stellaire → Planète</strong>
      <p>Les planètes sont publiées sur Discord (un post par planète et par secteur). Le gouverneur, la faction et le chef de faction peuvent y lancer des productions, recruter des soldats et stationner des vaisseaux. Le contrôle d’un secteur correspond à la part de ses planètes tenues par chaque faction.</p></div></div>
    <div class="plan-toolbar">
      <div class="fac-tabs">${tabs.map(([key, text, count]) => `<button type="button" class="fac-tab ${planState.tab === key ? 'active' : ''}" onclick="planChangerOnglet('${key}')">${text} <small>${count}</small></button>`).join('')}</div>
      <button class="btn-principal" onclick="${open}">＋ ${label}</button>
    </div>
    ${list}`;
}

// ---------- Listes ----------
function planActionsHTML(kind, id, name) {
  return `<div class="production-actions"><button class="btn-secondaire" onclick="planOuvrir${kind}('${jsAttr(id)}')">Modifier</button><button class="btn-secondaire btn-danger" onclick="planSupprimer('${kind}','${jsAttr(id)}','${jsAttr(name)}')">Supprimer</button></div>`;
}

function planVide(text) { return `<div class="etat-vide"><div class="etat-vide-icone">🛰️</div><p>${text}</p></div>`; }

function planPlanetesHTML() {
  const { planets, systems, sectors } = planState.data;
  if (!planets.length) return planVide('Aucune planète pour le moment.');
  const sysById = new Map(systems.map(s => [s._id, s])); const secById = new Map(sectors.map(s => [s._id, s]));
  return `<div class="production-grid">${planets.map(planet => {
    const system = sysById.get(planet.systemId); const sector = system ? secById.get(system.sectorId) : null;
    const resources = (planet.resources || []).map(r => { const item = planItem(r.itemId); return `${escapeHtml(item?.emoji || '📦')} ${escapeHtml(item?.name || r.itemId)}`; });
    const sold = planet.soldiers || {};
    const regen = sold.regenAmount ? ` · +${planNum(sold.regenAmount)} / ${planNum(sold.regenIntervalMinutes)} min` : '';
    return `<article class="production-card" ${planet.enabled === false ? 'style="opacity:.55"' : ''}>
      <div class="production-card-head"><span class="production-icon">${escapeHtml(planet.emoji || '🪐')}</span><div class="production-card-title"><h3>${escapeHtml(planet.name)}</h3><p>${escapeHtml(planet.description || 'Aucune description.')}</p></div><span class="production-time">${planet.enabled === false ? '⏸ Masquée' : '✅ Publiée'}</span></div>
      <div class="production-columns production-columns-three">
        <div class="production-preview"><strong>🧭 Emplacement</strong><p>${sector ? `${escapeHtml(sector.emoji || '🌌')} ${escapeHtml(sector.name)}` : '—'}<br>${system ? `${escapeHtml(system.emoji || '⭐')} ${escapeHtml(system.name)}` : 'Sans système'}</p></div>
        <div class="production-preview"><strong>🏴 Faction &amp; gouverneur</strong><p>${planet.factionKey ? escapeHtml(planFaction(planet.factionKey)) : 'Non contrôlée'}<br>👤 ${escapeHtml(planet.governorName || 'Aucun gouverneur')}</p></div>
        <div class="production-preview"><strong>⛏️ Ressources · 🪖 Soldats</strong><p>${resources.length ? resources.join(', ') : 'Aucune ressource'}<br>🪖 ${planNum(sold.available)} / ${planNum(sold.max)}${regen}</p></div>
      </div>${planActionsHTML('Planete', planet._id, planet.name)}</article>`;
  }).join('')}</div>`;
}

function planSystemesHTML() {
  const { systems, sectors, planets } = planState.data;
  if (!systems.length) return planVide('Aucun système stellaire pour le moment.');
  const secById = new Map(sectors.map(s => [s._id, s]));
  return `<div class="production-grid">${systems.map(system => {
    const sector = secById.get(system.sectorId);
    const inSystem = planets.filter(p => p.systemId === system._id);
    return `<article class="production-card"><div class="production-card-head"><span class="production-icon">${escapeHtml(system.emoji || '⭐')}</span><div class="production-card-title"><h3>${escapeHtml(system.name)}</h3><p>${escapeHtml(system.description || 'Aucune description.')}</p></div><span class="production-time">${sector ? `${escapeHtml(sector.emoji || '🌌')} ${escapeHtml(sector.name)}` : 'Sans secteur'}</span></div>
      <div class="production-columns"><div class="production-preview"><strong>🪐 Planètes (${inSystem.length})</strong><p>${inSystem.length ? inSystem.map(p => `${escapeHtml(p.emoji || '🪐')} ${escapeHtml(p.name)}`).join(', ') : 'Aucune'}</p></div></div>
      ${planActionsHTML('Systeme', system._id, system.name)}</article>`;
  }).join('')}</div>`;
}

function planSecteursHTML() {
  const { sectors, systems } = planState.data;
  if (!sectors.length) return planVide('Aucun secteur pour le moment.');
  return `<div class="production-grid">${sectors.map(sector => {
    const control = sector.control || { total: 0, entries: [], neutral: { planets: 0, percent: 0 } };
    const bars = control.total
      ? [...control.entries.map(e => `<div class="plan-control"><div class="plan-control-head"><span>${escapeHtml(planFaction(e.factionKey))}</span><b>${e.percent} %</b></div><div class="plan-bar"><i style="width:${e.percent}%"></i></div><small>${e.planets}/${control.total} planète(s) · 🪖 ${planNum(e.soldiers)} soldats disponibles</small></div>`),
        control.neutral.planets ? `<div class="plan-control"><div class="plan-control-head"><span>Non contrôlé</span><b>${control.neutral.percent} %</b></div><div class="plan-bar plan-bar-neutral"><i style="width:${control.neutral.percent}%"></i></div><small>${control.neutral.planets}/${control.total} planète(s)</small></div>` : ''].join('')
      : '<p>Aucune planète dans ce secteur.</p>';
    return `<article class="production-card"><div class="production-card-head"><span class="production-icon">${escapeHtml(sector.emoji || '🌌')}</span><div class="production-card-title"><h3>${escapeHtml(sector.name)}</h3><p>${escapeHtml(sector.description || 'Aucune description.')}</p></div><span class="production-time">⭐ ${systems.filter(s => s.sectorId === sector._id).length} système(s)</span></div>
      <div class="production-columns"><div class="production-preview"><strong>⚔️ Contrôle du secteur</strong>${bars}</div></div>
      ${planActionsHTML('Secteur', sector._id, sector.name)}</article>`;
  }).join('')}</div>`;
}

// ---------- Panneau d'édition ----------
function planOuvrirPanneau(titre, html) {
  document.getElementById('overlay-catalogue').classList.add('visible');
  document.getElementById('panneau-catalogue').classList.add('ouvert');
  document.getElementById('panneau-catalogue-titre').textContent = titre;
  document.getElementById('panneau-catalogue-corps').innerHTML = html;
}
const planVal = (id) => document.getElementById(id)?.value ?? '';

function planOptions(rows, selected, empty) {
  return `<option value="">${escapeHtml(empty)}</option>${rows.map(([value, text]) => `<option value="${escapeAttr(value)}" ${String(selected || '') === String(value) ? 'selected' : ''}>${escapeHtml(text)}</option>`).join('')}`;
}

async function planEnregistrer(kind, path, id, body) {
  const button = document.getElementById('btn-plan-save');
  if (button) button.disabled = true;
  try {
    await planApi(id ? `/api/planetes/${path}/${encodeURIComponent(id)}` : `/api/planetes/${path}`, id ? 'PATCH' : 'POST', body);
    toast(id ? `${kind} enregistré(e).` : `${kind} créé(e).`, 'succes');
    fermerCataloguePanel();
    await chargerPlanetesPage();
  } catch (err) {
    toast(`Échec : ${err.message}`, 'erreur');
    if (button) button.disabled = false;
  }
}

// --- Secteur
function planOuvrirSecteur(id) {
  const sector = id ? planState.data.sectors.find(s => s._id === id) : null;
  planOuvrirPanneau(sector ? `Modifier — ${sector.name}` : 'Nouveau secteur', `
    <div class="section-titre">${sector ? '✏️ Modifier le secteur' : '➕ Créer un secteur'}</div>
    <div class="grille-champs"><div class="champ"><label for="f-plan-name">Nom</label><input id="f-plan-name" maxlength="100" value="${escapeAttr(sector?.name || '')}" placeholder="Ex. Mid Rim"></div>
    <div class="champ"><label for="f-plan-emoji">Emoji</label><input id="f-plan-emoji" maxlength="8" value="${escapeAttr(sector?.emoji || '🌌')}"></div></div>
    <div class="champ"><label for="f-plan-desc">Description</label><textarea id="f-plan-desc" maxlength="1000">${escapeHtml(sector?.description || '')}</textarea></div>
    <p class="section-note">Le contrôle du secteur est calculé automatiquement : part des planètes de ses systèmes tenues par chaque faction.</p>
    <div class="actions-panneau"><button class="btn-principal" id="btn-plan-save" onclick="planSauverSecteur('${jsAttr(sector?._id || '')}')">${sector ? 'Enregistrer' : 'Créer le secteur'}</button></div>`);
}
function planSauverSecteur(id) {
  planEnregistrer('Secteur', 'secteurs', id, { name: planVal('f-plan-name'), emoji: planVal('f-plan-emoji'), description: planVal('f-plan-desc') });
}

// --- Système stellaire
function planOuvrirSysteme(id) {
  const system = id ? planState.data.systems.find(s => s._id === id) : null;
  planOuvrirPanneau(system ? `Modifier — ${system.name}` : 'Nouveau système stellaire', `
    <div class="section-titre">${system ? '✏️ Modifier le système' : '➕ Créer un système stellaire'}</div>
    <div class="grille-champs"><div class="champ"><label for="f-plan-name">Nom</label><input id="f-plan-name" maxlength="100" value="${escapeAttr(system?.name || '')}" placeholder="Ex. Système Tatoo"></div>
    <div class="champ"><label for="f-plan-emoji">Emoji</label><input id="f-plan-emoji" maxlength="8" value="${escapeAttr(system?.emoji || '⭐')}"></div></div>
    <div class="champ"><label for="f-plan-sector">Secteur</label><select id="f-plan-sector">${planOptions(planState.data.sectors.map(s => [s._id, `${s.emoji || '🌌'} ${s.name}`]), system?.sectorId, '— Aucun secteur —')}</select></div>
    <div class="champ"><label for="f-plan-desc">Description</label><textarea id="f-plan-desc" maxlength="1000">${escapeHtml(system?.description || '')}</textarea></div>
    <div class="actions-panneau"><button class="btn-principal" id="btn-plan-save" onclick="planSauverSysteme('${jsAttr(system?._id || '')}')">${system ? 'Enregistrer' : 'Créer le système'}</button></div>`);
}
function planSauverSysteme(id) {
  planEnregistrer('Système stellaire', 'systemes', id, { name: planVal('f-plan-name'), emoji: planVal('f-plan-emoji'), description: planVal('f-plan-desc'), sectorId: planVal('f-plan-sector') || null });
}

// --- Planète
async function planOuvrirPlanete(id) {
  const planet = id ? planState.data.planets.find(p => p._id === id) : null;
  if (!planState.personnages) {
    try { planState.personnages = await planApi('/api/planetes/personnages'); } catch (err) { planState.personnages = []; toast(`Personnages indisponibles : ${err.message}`, 'erreur'); }
  }
  planState.resources = (planet?.resources || []).map(r => r.itemId);
  const sold = planet?.soldiers || { available: 0, max: 0, regenAmount: 0, regenIntervalMinutes: 1440 };
  const secById = new Map(planState.data.sectors.map(s => [s._id, s]));
  const systemRows = planState.data.systems.map(s => [s._id, `${s.emoji || '⭐'} ${s.name}${secById.get(s.sectorId) ? ` — ${secById.get(s.sectorId).name}` : ''}`]);
  const datalist = planState.objets.map(o => `<option value="${escapeAttr(o.name)}"></option>`).join('');
  planOuvrirPanneau(planet ? `Modifier — ${planet.name}` : 'Nouvelle planète', `
    <div class="section-titre">${planet ? '✏️ Modifier la planète' : '➕ Créer une planète'}</div>
    <div class="grille-champs"><div class="champ"><label for="f-plan-name">Nom</label><input id="f-plan-name" maxlength="100" value="${escapeAttr(planet?.name || '')}" placeholder="Ex. Tatooine"></div>
    <div class="champ"><label for="f-plan-emoji">Emoji</label><input id="f-plan-emoji" maxlength="8" value="${escapeAttr(planet?.emoji || '🪐')}"></div></div>
    <div class="champ"><label for="f-plan-desc">Description</label><textarea id="f-plan-desc" maxlength="1500">${escapeHtml(planet?.description || '')}</textarea></div>
    <div class="section-titre">🧭 Emplacement</div>
    <div class="champ"><label for="f-plan-system">Système stellaire</label><select id="f-plan-system">${planOptions(systemRows, planet?.systemId, '— Aucun système —')}</select></div>
    <div class="section-titre">🏴 Contrôle</div>
    <div class="champ"><label for="f-plan-faction">Faction qui contrôle la planète</label><select id="f-plan-faction">${planOptions(planState.data.factions.map(f => [f.key, f.label]), planet?.factionKey, '— Aucune (non contrôlée) —')}</select></div>
    <div class="champ"><label for="f-plan-governor">Gouverneur (personnage)</label><select id="f-plan-governor">${planOptions(planState.personnages.map(p => [p.id, p.role ? `${p.name} — ${p.role}` : p.name]), planet?.governorProfileId, '— Aucun gouverneur —')}</select></div>
    <p class="section-note">Le gouverneur et le chef de la faction peuvent lancer des productions, recruter des soldats et stationner des vaisseaux depuis Discord. Changer de faction retire les vaisseaux stationnés.</p>
    <div class="section-titre">⛏️ Ressources de la planète</div>
    <div id="plan-resources" class="plan-chips">${planResourcesHTML()}</div>
    <div class="plan-add"><input id="f-plan-resource" list="plan-objets" placeholder="Nom d’un objet du catalogue…" autocomplete="off"><datalist id="plan-objets">${datalist}</datalist><button type="button" class="btn-secondaire" onclick="planAjouterRessource()">＋ Ajouter</button></div>
    <p class="section-note">Seules les productions qui fabriquent au moins une de ces ressources peuvent être lancées depuis cette planète.</p>
    <div class="section-titre">🪖 Soldats</div>
    <div class="grille-champs"><div class="champ"><label for="f-plan-sold-available">Disponibles</label><input id="f-plan-sold-available" type="number" min="0" step="1" value="${Number(sold.available) || 0}"></div>
    <div class="champ"><label for="f-plan-sold-max">Maximum</label><input id="f-plan-sold-max" type="number" min="0" step="1" value="${Number(sold.max) || 0}"></div>
    <div class="champ"><label for="f-plan-sold-regen">Régénération (soldats)</label><input id="f-plan-sold-regen" type="number" min="0" step="1" value="${Number(sold.regenAmount) || 0}"></div>
    <div class="champ"><label for="f-plan-sold-interval">Toutes les (minutes)</label><input id="f-plan-sold-interval" type="number" min="1" step="1" value="${Number(sold.regenIntervalMinutes) || 1440}"></div></div>
    <p class="section-note">Recruter des soldats les retire de la réserve de la planète et les ajoute aux troupes de sa faction. Laisse la régénération à 0 pour une réserve qui ne se remplit pas seule.</p>
    <div class="champ champ-case"><label class="case-label"><input type="checkbox" id="f-plan-enabled" ${planet?.enabled === false ? '' : 'checked'}> Publier cette planète sur Discord</label></div>
    <div class="actions-panneau"><button class="btn-principal" id="btn-plan-save" onclick="planSauverPlanete('${jsAttr(planet?._id || '')}')">${planet ? 'Enregistrer' : 'Créer la planète'}</button></div>`);
}

function planResourcesHTML() {
  if (!planState.resources.length) return '<span class="section-note">Aucune ressource.</span>';
  return planState.resources.map((id, index) => { const item = planItem(id); return `<span class="plan-chip">${escapeHtml(item?.emoji || '📦')} ${escapeHtml(item?.name || id)}<button type="button" aria-label="Retirer" onclick="planRetirerRessource(${index})">✕</button></span>`; }).join('');
}
function planAjouterRessource() {
  const input = document.getElementById('f-plan-resource');
  const text = String(input.value || '').trim().toLowerCase();
  if (!text) return;
  const item = planState.objets.find(o => o.name.toLowerCase() === text || o.id.toLowerCase() === text);
  if (!item) return toast('Objet introuvable dans le catalogue : choisis-en un dans la liste.', 'erreur');
  if (planState.resources.includes(item.id)) return toast('Cette ressource est déjà ajoutée.', 'erreur');
  planState.resources.push(item.id);
  input.value = '';
  document.getElementById('plan-resources').innerHTML = planResourcesHTML();
}
function planRetirerRessource(index) {
  planState.resources.splice(index, 1);
  document.getElementById('plan-resources').innerHTML = planResourcesHTML();
}
function planSauverPlanete(id) {
  planEnregistrer('Planète', 'planetes', id, {
    name: planVal('f-plan-name'), emoji: planVal('f-plan-emoji'), description: planVal('f-plan-desc'),
    systemId: planVal('f-plan-system') || null, factionKey: planVal('f-plan-faction') || null, governorProfileId: planVal('f-plan-governor') || null,
    resources: planState.resources.map(itemId => ({ itemId })),
    soldiers: { available: planVal('f-plan-sold-available'), max: planVal('f-plan-sold-max'), regenAmount: planVal('f-plan-sold-regen'), regenIntervalMinutes: planVal('f-plan-sold-interval') },
    enabled: document.getElementById('f-plan-enabled').checked,
  });
}

// ---------- Suppression ----------
async function planSupprimer(kind, id, name) {
  const path = { Planete: 'planetes', Systeme: 'systemes', 'Secteur': 'secteurs' }[kind];
  const label = { Planete: 'la planète', Systeme: 'le système stellaire', Secteur: 'le secteur' }[kind];
  const ok = await confirmerAction({ titre: 'Supprimer', message: `Supprimer ${label} « ${name} » ? Son post Discord sera retiré à la prochaine synchronisation.`, texteValider: 'Supprimer' });
  if (!ok) return;
  try { await planApi(`/api/planetes/${path}/${encodeURIComponent(id)}`, 'DELETE'); toast('Supprimé.', 'succes'); await chargerPlanetesPage(); }
  catch (err) { toast(`Échec : ${err.message}`, 'erreur'); }
}
