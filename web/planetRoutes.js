// Routes API de la page « Planètes » : secteurs, systèmes stellaires et planètes.
// Branché dans server.js APRÈS le middleware /api (donc réservé au Staff).
const store = require('../Data/planetStore.js');
const factionStore = require('../Data/factionStore.js');
const { connect } = require('../Data/mongo.js');

function fail(res, err, status = 400) {
  res.status(status).json({ error: err?.message || String(err) });
}

/** Tout ce dont la page a besoin en un seul appel. */
async function buildOverview() {
  await factionStore.loadFactionDefs();
  const db = await connect();
  const [sectors, systems, planets] = await Promise.all([store.listSectors(), store.listSystems(), store.listPlanets()]);

  const governorIds = [...new Set(planets.map(p => p.governorProfileId).filter(Boolean))];
  const governors = governorIds.length
    ? await db.collection('profils').find({ _id: { $in: governorIds } }, { projection: { _id: 1, nomPrenom: 1, userId: 1 } }).toArray()
    : [];
  const governorById = new Map(governors.map(doc => [String(doc._id), doc]));

  return {
    sectors: sectors.map(sector => ({ ...sector, control: store.computeSectorControl(sector._id, systems, planets) })),
    systems,
    planets: planets.map(planet => ({
      ...planet,
      governorName: planet.governorProfileId ? (governorById.get(String(planet.governorProfileId))?.nomPrenom || null) : null,
    })),
    factions: factionStore.listFactionDefs().map(f => ({ key: f.key, label: f.label })),
  };
}

function register(app, { logFromReq }) {
  const base = '/api/planetes';
  const log = (req, action, details) => { try { logFromReq?.(req, action, details); } catch { /* journal facultatif */ } };

  app.get(`${base}`, async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); res.json(await buildOverview()); } catch (err) { fail(res, err, 500); }
  });

  // Liste légère des secteurs (pour rattacher une possession à un secteur).
  app.get(`${base}/secteurs`, async (req, res) => {
    try {
      const sectors = await store.listSectors();
      res.set('Cache-Control', 'no-store');
      res.json(sectors.map(s => ({ id: String(s._id), name: s.name, emoji: s.emoji || '🌌' })));
    } catch (err) { fail(res, err, 500); }
  });

  // Personnages proposés comme gouverneurs (liste légère).
  app.get(`${base}/personnages`, async (req, res) => {
    try {
      const docs = await (await connect()).collection('profils')
        .find({ _id: { $not: /^__/ } }, { projection: { _id: 1, nomPrenom: 1, roleName: 1 } })
        .sort({ nomPrenom: 1 }).toArray();
      res.set('Cache-Control', 'no-store');
      res.json(docs.map(doc => ({ id: String(doc._id), name: doc.nomPrenom || String(doc._id), role: doc.roleName || '' })));
    } catch (err) { fail(res, err, 500); }
  });

  // Ressources possibles : objets du catalogue.
  app.get(`${base}/objets`, async (req, res) => {
    try {
      const docs = await (await connect()).collection('item_catalog')
        .find({ _id: { $not: /^__/ } }, { projection: { _id: 1, name: 1, emoji: 1 } }).sort({ name: 1 }).toArray();
      res.set('Cache-Control', 'no-store');
      res.json(docs.map(doc => ({ id: String(doc._id), name: doc.name || String(doc._id), emoji: doc.emoji || '📦' })));
    } catch (err) { fail(res, err, 500); }
  });

  const crud = (path, label, api, nameOf) => {
    app.post(`${base}/${path}`, async (req, res) => {
      try {
        const doc = await api.create(req.body || {});
        log(req, `${label} créé(e)`, nameOf(doc));
        res.json(doc);
      } catch (err) { fail(res, err); }
    });
    app.patch(`${base}/${path}/:id`, async (req, res) => {
      try {
        const doc = await api.update(req.params.id, req.body || {});
        log(req, `${label} modifié(e)`, nameOf(doc));
        res.json(doc);
      } catch (err) { fail(res, err); }
    });
    app.delete(`${base}/${path}/:id`, async (req, res) => {
      try {
        const doc = await api.remove(req.params.id);
        if (!doc) return fail(res, new Error('Élément introuvable.'), 404);
        log(req, `${label} supprimé(e)`, nameOf(doc));
        res.json({ ok: true });
      } catch (err) { fail(res, err); }
    });
  };

  crud('secteurs', 'Secteur', { create: store.createSector, update: store.updateSector, remove: store.deleteSector }, d => d.name);
  crud('systemes', 'Système stellaire', { create: store.createSystem, update: store.updateSystem, remove: store.deleteSystem }, d => d.name);
  crud('planetes', 'Planète', { create: store.createPlanet, update: store.updatePlanet, remove: store.deletePlanet }, d => d.name);
}

module.exports = { register };