// Secteurs, systèmes stellaires et planètes (stockage commun bot + site).
// Hiérarchie : Secteur  →  Système stellaire  →  Planète.
// Ce fichier est identique côté bot et côté site : les deux partagent la même base MongoDB.
const crypto = require('crypto');
const { connect } = require('./mongo.js');
const factions = require('./factionStore.js');

const COL_SECTORS = 'planet_sectors';
const COL_SYSTEMS = 'planet_systems';
const COL_PLANETS = 'planets';
const MAX_ITEM = 1_000_000_000;
const MAX_INTERVAL_MINUTES = 525600;
const MAX_RESOURCES = 20;
const MAX_STATIONED_SHIPS = 25;
let regenBusy = false;

async function col(name) { return (await connect()).collection(name); }
const sectorsCol = () => col(COL_SECTORS);
const systemsCol = () => col(COL_SYSTEMS);
const planetsCol = () => col(COL_PLANETS);

const cleanText = (value, max = 100) => String(value ?? '').trim().slice(0, max);
const newId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
function intIn(value, { min = 0, max = MAX_ITEM, fallback = 0 } = {}) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// ---------------------------------------------------------------------------
// Secteurs
// ---------------------------------------------------------------------------
async function listSectors() { return (await sectorsCol()).find({}).sort({ name: 1 }).toArray(); }
async function getSector(id) { return (await sectorsCol()).findOne({ _id: String(id || '') }); }

function normalizeSector(body, previous = null) {
  const name = cleanText(body?.name ?? previous?.name, 100);
  if (!name) throw new Error('Le nom du secteur est obligatoire.');
  return {
    name,
    emoji: cleanText(body?.emoji ?? previous?.emoji ?? '🌌', 8) || '🌌',
    description: cleanText(body?.description ?? previous?.description, 1000),
    updatedAt: new Date(),
  };
}
async function createSector(body) {
  const doc = { _id: newId('sector'), ...normalizeSector(body), createdAt: new Date() };
  await (await sectorsCol()).insertOne(doc);
  return doc;
}
async function updateSector(id, body) {
  const c = await sectorsCol();
  const before = await c.findOne({ _id: String(id) });
  if (!before) throw new Error('Secteur introuvable.');
  await c.updateOne({ _id: before._id }, { $set: normalizeSector(body, before) });
  return c.findOne({ _id: before._id });
}
async function deleteSector(id) {
  const c = await sectorsCol();
  const sector = await c.findOne({ _id: String(id) });
  if (!sector) return null;
  const used = await (await systemsCol()).countDocuments({ sectorId: sector._id });
  if (used) throw new Error(`Ce secteur contient encore ${used} système(s) stellaire(s). Déplace ou supprime-les d’abord.`);
  await c.deleteOne({ _id: sector._id });
  return sector;
}

// ---------------------------------------------------------------------------
// Systèmes stellaires
// ---------------------------------------------------------------------------
async function listSystems() { return (await systemsCol()).find({}).sort({ name: 1 }).toArray(); }
async function getSystem(id) { return (await systemsCol()).findOne({ _id: String(id || '') }); }

async function normalizeSystem(body, previous = null) {
  const name = cleanText(body?.name ?? previous?.name, 100);
  if (!name) throw new Error('Le nom du système stellaire est obligatoire.');
  const rawSector = body && 'sectorId' in body ? body.sectorId : previous?.sectorId;
  const sectorId = rawSector ? String(rawSector) : null;
  if (sectorId && !await getSector(sectorId)) throw new Error('Secteur introuvable.');
  return {
    name,
    emoji: cleanText(body?.emoji ?? previous?.emoji ?? '⭐', 8) || '⭐',
    description: cleanText(body?.description ?? previous?.description, 1000),
    sectorId,
    updatedAt: new Date(),
  };
}
async function createSystem(body) {
  const doc = { _id: newId('system'), ...await normalizeSystem(body), createdAt: new Date() };
  await (await systemsCol()).insertOne(doc);
  return doc;
}
async function updateSystem(id, body) {
  const c = await systemsCol();
  const before = await c.findOne({ _id: String(id) });
  if (!before) throw new Error('Système stellaire introuvable.');
  await c.updateOne({ _id: before._id }, { $set: await normalizeSystem(body, before) });
  return c.findOne({ _id: before._id });
}
async function deleteSystem(id) {
  const c = await systemsCol();
  const system = await c.findOne({ _id: String(id) });
  if (!system) return null;
  const used = await (await planetsCol()).countDocuments({ systemId: system._id });
  if (used) throw new Error(`Ce système contient encore ${used} planète(s). Déplace ou supprime-les d’abord.`);
  await c.deleteOne({ _id: system._id });
  return system;
}

// ---------------------------------------------------------------------------
// Planètes
// ---------------------------------------------------------------------------
async function listPlanets() { return (await planetsCol()).find({}).sort({ name: 1 }).toArray(); }
async function getPlanet(id) { return (await planetsCol()).findOne({ _id: String(id || '') }); }

async function normalizeResources(list) {
  const ids = [...new Set((Array.isArray(list) ? list : []).map(row => String(row?.itemId ?? row ?? '').trim()).filter(Boolean))];
  if (ids.length > MAX_RESOURCES) throw new Error(`Une planète est limitée à ${MAX_RESOURCES} ressources.`);
  for (const id of ids) if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Identifiant de ressource invalide.');
  if (ids.length) {
    const found = await (await col('item_catalog')).find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray();
    const known = new Set(found.map(doc => String(doc._id)));
    const missing = ids.filter(id => !known.has(id));
    if (missing.length) throw new Error(`Ressource introuvable dans le catalogue : ${missing.join(', ')}.`);
  }
  return ids.map(itemId => ({ itemId }));
}

/** Réserve de soldats recrutables de la planète (régénérée périodiquement). */
function normalizeSoldiers(input, previous = null) {
  const src = input || {};
  const old = previous || {};
  const max = intIn(src.max ?? old.max, { min: 0 });
  const available = Math.min(max, intIn(src.available ?? old.available, { min: 0 }));
  const regenAmount = intIn(src.regenAmount ?? old.regenAmount, { min: 0 });
  const regenIntervalMinutes = regenAmount ? intIn(src.regenIntervalMinutes ?? old.regenIntervalMinutes, { min: 1, max: MAX_INTERVAL_MINUTES, fallback: 1440 }) : 0;
  return { available, max, regenAmount, regenIntervalMinutes };
}

async function normalizePlanet(body, previous = null) {
  const b = body || {};
  const name = cleanText(b.name ?? previous?.name, 100);
  if (!name) throw new Error('Le nom de la planète est obligatoire.');

  const rawSystem = 'systemId' in b ? b.systemId : previous?.systemId;
  const systemId = rawSystem ? String(rawSystem) : null;
  if (systemId && !await getSystem(systemId)) throw new Error('Système stellaire introuvable.');

  const rawFaction = 'factionKey' in b ? b.factionKey : previous?.factionKey;
  const factionKey = rawFaction ? String(rawFaction) : null;
  if (factionKey) {
    await factions.loadFactionDefs();
    if (!factions.getFactionDef(factionKey)) throw new Error('Faction inconnue.');
  }

  const rawGovernor = 'governorProfileId' in b ? b.governorProfileId : previous?.governorProfileId;
  const governorProfileId = rawGovernor ? String(rawGovernor) : null;
  if (governorProfileId && !await (await col('profils')).findOne({ _id: governorProfileId }, { projection: { _id: 1 } })) {
    throw new Error('Le personnage choisi comme gouverneur est introuvable.');
  }

  const resources = 'resources' in b ? await normalizeResources(b.resources) : (previous?.resources || []);
  const soldiers = normalizeSoldiers(b.soldiers, previous?.soldiers);

  return {
    name,
    emoji: cleanText(b.emoji ?? previous?.emoji ?? '🪐', 8) || '🪐',
    description: cleanText(b.description ?? previous?.description, 1500),
    systemId, factionKey, governorProfileId, resources, soldiers,
    enabled: 'enabled' in b ? b.enabled !== false : previous?.enabled !== false,
    updatedAt: new Date(),
  };
}

async function createPlanet(body) {
  const fields = await normalizePlanet(body);
  const now = new Date();
  const nextRegenAt = fields.soldiers.regenAmount ? new Date(now.getTime() + fields.soldiers.regenIntervalMinutes * 60_000) : null;
  const doc = { _id: newId('planet'), ...fields, stationedShipIds: [], nextRegenAt, createdAt: now };
  await (await planetsCol()).insertOne(doc);
  return doc;
}

async function updatePlanet(id, body) {
  const c = await planetsCol();
  const before = await c.findOne({ _id: String(id) });
  if (!before) throw new Error('Planète introuvable.');
  const fields = await normalizePlanet(body, before);
  let nextRegenAt = before.nextRegenAt || null;
  if (!fields.soldiers.regenAmount) nextRegenAt = null;
  else if (!before.soldiers?.regenAmount || before.soldiers.regenIntervalMinutes !== fields.soldiers.regenIntervalMinutes || !nextRegenAt) {
    nextRegenAt = new Date(Date.now() + fields.soldiers.regenIntervalMinutes * 60_000);
  }
  // Un changement de faction renvoie les vaisseaux stationnés : ils appartiennent à l'ancienne faction.
  const stationedShipIds = fields.factionKey === before.factionKey ? (before.stationedShipIds || []) : [];
  await c.updateOne({ _id: before._id }, { $set: { ...fields, nextRegenAt, stationedShipIds } });
  return c.findOne({ _id: before._id });
}

async function deletePlanet(id) {
  const c = await planetsCol();
  const planet = await c.findOne({ _id: String(id) });
  if (!planet) return null;
  await c.deleteOne({ _id: planet._id });
  return planet;
}

// ---------------------------------------------------------------------------
// Actions de jeu (bot)
// ---------------------------------------------------------------------------
/**
 * Recrute des soldats : ils quittent la réserve de la planète pour rejoindre les troupes de sa faction.
 * Le retrait est atomique (deux joueurs ne peuvent pas prendre les mêmes soldats).
 */
async function recruitSoldiers(planetId, amount) {
  const n = intIn(amount, { min: 0, max: MAX_ITEM });
  if (n < 1) throw new Error('Indique un nombre de soldats supérieur à 0.');
  const c = await planetsCol();
  const taken = await c.findOneAndUpdate(
    { _id: String(planetId), factionKey: { $ne: null }, 'soldiers.available': { $gte: n } },
    { $inc: { 'soldiers.available': -n }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  const planet = taken?.value !== undefined ? taken.value : taken; // selon la version du driver
  if (!planet) {
    const current = await getPlanet(planetId);
    if (!current) throw new Error('Planète introuvable.');
    if (!current.factionKey) throw new Error('Cette planète n’est contrôlée par aucune faction : il n’y a personne à qui confier les soldats.');
    throw new Error(`Il ne reste que ${(current.soldiers?.available || 0).toLocaleString('fr-FR')} soldat(s) disponible(s) sur cette planète.`);
  }
  try {
    const troops = await factions.adjustTroops(planet.factionKey, n);
    return { planet, recruited: n, troops };
  } catch (err) {
    await c.updateOne({ _id: planet._id }, { $inc: { 'soldiers.available': n } }); // remboursement de la réserve
    throw err;
  }
}

/** Remplace la liste des vaisseaux stationnés (vaisseaux de la faction de la planète uniquement). */
async function setStationedShips(planetId, shipIds) {
  const c = await planetsCol();
  const planet = await c.findOne({ _id: String(planetId) });
  if (!planet) throw new Error('Planète introuvable.');
  if (!planet.factionKey) throw new Error('Cette planète n’est contrôlée par aucune faction.');
  const ids = [...new Set((Array.isArray(shipIds) ? shipIds : []).map(String))];
  if (ids.length > MAX_STATIONED_SHIPS) throw new Error(`Une planète peut accueillir ${MAX_STATIONED_SHIPS} vaisseaux au maximum.`);
  const own = new Set((await factions.listShips(planet.factionKey)).map(ship => String(ship.id)));
  if (ids.some(id => !own.has(id))) throw new Error('Seuls les vaisseaux de la faction qui contrôle la planète peuvent y être stationnés.');
  // Un vaisseau ne peut être qu'à un seul endroit à la fois.
  if (ids.length) await c.updateMany({ _id: { $ne: planet._id }, stationedShipIds: { $in: ids } }, { $pull: { stationedShipIds: { $in: ids } } });
  await c.updateOne({ _id: planet._id }, { $set: { stationedShipIds: ids, updatedAt: new Date() } });
  return getPlanet(planet._id);
}

/** Régénère la réserve de soldats des planètes dont l'échéance est passée. */
async function processDueSoldierRegen(now = new Date()) {
  if (regenBusy) return;
  regenBusy = true;
  try {
    const c = await planetsCol();
    const due = await c.find({ 'soldiers.regenAmount': { $gt: 0 }, nextRegenAt: { $lte: now } }).limit(200).toArray();
    for (const planet of due) {
      const intervalMs = Math.max(60_000, Number(planet.soldiers?.regenIntervalMinutes) * 60_000 || 60_000);
      let next = new Date(new Date(planet.nextRegenAt).getTime() + intervalMs);
      while (next <= now) next = new Date(next.getTime() + intervalMs); // pas de rattrapage massif après une coupure
      await c.updateOne(
        { _id: planet._id, nextRegenAt: planet.nextRegenAt },
        [{ $set: {
          nextRegenAt: next,
          'soldiers.available': { $min: ['$soldiers.max', { $add: ['$soldiers.available', '$soldiers.regenAmount'] }] },
        } }],
      );
    }
  } finally { regenBusy = false; }
}

// ---------------------------------------------------------------------------
// Contrôle d'un secteur
// ---------------------------------------------------------------------------
/**
 * Répartition du contrôle d'un secteur : part des planètes tenues par chaque faction (en %)
 * et soldats disponibles dans ces planètes. Les planètes désactivées ne comptent pas.
 */
function computeSectorControl(sectorId, systems, planets) {
  const systemIds = new Set(systems.filter(s => s.sectorId === sectorId).map(s => s._id));
  const inSector = planets.filter(p => p.enabled !== false && p.systemId && systemIds.has(p.systemId));
  const total = inSector.length;
  const byFaction = new Map();
  let neutral = 0;
  for (const planet of inSector) {
    if (!planet.factionKey) { neutral++; continue; }
    const entry = byFaction.get(planet.factionKey) || { factionKey: planet.factionKey, planets: 0, soldiers: 0 };
    entry.planets++;
    entry.soldiers += Number(planet.soldiers?.available) || 0;
    byFaction.set(planet.factionKey, entry);
  }
  const pct = (count) => (total ? Math.round((count / total) * 1000) / 10 : 0);
  const entries = [...byFaction.values()]
    .map(entry => ({ ...entry, percent: pct(entry.planets) }))
    .sort((a, b) => b.planets - a.planets || b.soldiers - a.soldiers);
  return { total, entries, neutral: { planets: neutral, percent: pct(neutral) } };
}

module.exports = {
  listSectors, getSector, createSector, updateSector, deleteSector,
  listSystems, getSystem, createSystem, updateSystem, deleteSystem,
  listPlanets, getPlanet, createPlanet, updatePlanet, deletePlanet,
  recruitSoldiers, setStationedShips, processDueSoldierRegen, computeSectorControl,
};
