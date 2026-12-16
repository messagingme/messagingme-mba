'use strict';
/**
 * UN TOUR DU BANC DE LA CONSOLE (parité des deux CSM, lot 0, plan `docs/superpowers/plans/2026-12-16-parite-des-deux-csm-lots-0-1.md`,
 * tâche 0.2). Envoyé par stdin à `node -` dans le conteneur des workers (`scripts/` n'est pas dans l'image), comme les
 * sondes : `docker exec -i -w /app mba-worker node - <entrée en base64url>`. Le lanceur est `npm run csm:banc -- --console`.
 *
 * Il joue UN tour du client comme le panneau « Me faire accompagner » le joue : le message, puis les pas jusqu'à ce que le
 * CSM rende la main, par les VRAIES routes de la séance (`src/http/csm.ts`) de l'API déployée. Il accorde chaque appel que
 * la console soumet à l'accord du client, comme le client simulé, dont la consigne dit oui à ce qu'on lui propose. Puis il
 * relit le fil ENTIER de la séance en base, en lecture seule (la vue de la console cache les arguments, les résultats et le
 * coût), et l'écrit sur la sortie standard, sur une ligne JSON.
 *
 * 🔴 La session est signée DANS le conteneur, avec le secret des sessions, pour l'administrateur de l'espace de test ; elle
 * vit une heure et ne sort jamais du conteneur : la sortie ne porte que la séance. Aucune route nouvelle, aucune écriture
 * directe en base.
 * 🔴 La garde : l'espace attendu, dont le nom commence par « Banc CSM », jamais la SANDBOX, et un administrateur actif de
 * cet espace sous l'adresse donnée.
 * ⚠️ Le tour s'arrête de lui-même avant le délai du lanceur (`ECHEANCE_MS` sous ses 15 minutes) : un ssh coupé ne tue pas le
 * `node` du conteneur, qui jouerait encore, à nos frais, sur l'espace de test.
 */
const crypto = require('node:crypto');

/** Pourquoi le tour refuse de jouer, ou `null`. `attendu` : l'identifiant de l'espace de test que le lanceur a nommé. */
function garde(lu, attendu) {
  if (lu.espace === null) return 'espace introuvable';
  if (lu.espace.id !== attendu) return `l’espace lu (${lu.espace.id}) n’est pas celui du banc`;
  if (/sandbox/i.test(lu.espace.nom)) return 'jamais la SANDBOX';
  if (!/^Banc CSM(\s|$)/.test(lu.espace.nom)) {
    return `l’espace « ${lu.espace.nom} » n’est pas marqué de test : son nom doit commencer par « Banc CSM »`;
  }
  if (lu.admin === null) return 'aucun administrateur actif de cet espace sous cette adresse';
  // La console réserve les écritures aux administrateurs : un autre rôle échouerait plus loin, sans dire pourquoi.
  if (lu.admin.role !== 'admin') return `le compte n’est pas administrateur de cet espace (rôle « ${lu.admin.role} »)`;
  return null;
}

/** Une session de la console (`signSession`, `src/auth/token.ts` : HS256, `sub`, `tenantId`, `role`), d'une heure. */
function signer(s, secret, maintenant = Math.floor(Date.now() / 1000)) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const corps = `${b64({ alg: 'HS256' })}.${b64({ tenantId: s.tenantId, role: s.role, sub: s.userId, iat: maintenant, exp: maintenant + 3600 })}`;
  return `${corps}.${crypto.createHmac('sha256', secret).update(corps).digest('base64url')}`;
}

/**
 * Un filet contre une boucle sans fin, jamais la borne du produit : le serveur borne lui-même les appels au modèle d'un
 * message (`MAX_PAS_PAR_MESSAGE`), et chaque outil, chaque accord, chaque attente d'un pas occupé coûte ici une requête.
 */
const REQUETES_MAX = 200;
/** L'échéance du tour, sous les 15 minutes que le lanceur lui laisse ; et celle d'une requête, au-delà du délai d'un pas. */
const ECHEANCE_MS = 13 * 60_000;
const REQUETE_MS = 150_000;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

async function main(brut) {
  const fin = Date.now() + ECHEANCE_MS;
  const fs = require('node:fs');
  const tls = require('node:tls');
  const { Client } = require('/app/node_modules/pg');
  const entree = JSON.parse(Buffer.from(brut, 'base64url').toString('utf8'));
  const url = new URL(process.env.DATABASE_URL);
  const ssl = process.env.DB_SSL_CA_FILE
    ? { ca: fs.readFileSync(process.env.DB_SSL_CA_FILE, 'utf8'), checkServerIdentity: (_n, cert) => tls.checkServerIdentity(url.hostname, cert) }
    : undefined;
  const c = new Client({ connectionString: process.env.DATABASE_URL, ...(ssl ? { ssl } : {}) });
  const lire = async (sql, params) => {
    await c.query('begin read only');
    try { return (await c.query(sql, params)).rows; } finally { await c.query('rollback').catch(() => {}); }
  };
  await c.connect();
  try {
    const [espace] = await lire('select id::text as id, name as nom, offre_de_l_espace(id) as offre from tenants where id = $1', [entree.espace]);
    const [admin] = await lire(
      `select u.id::text as id, u.role from users u join identities i on i.id = u.identity_id
        where u.tenant_id = $1 and lower(i.email) = lower($2) and u.disabled_at is null and not u.invitation_en_attente`,
      [entree.espace, entree.admin]);
    const refus = garde({ espace: espace ?? null, admin: admin ?? null }, entree.espace);
    if (refus !== null) return { seanceId: null, erreur: refus };
    const jeton = signer({ userId: admin.id, tenantId: espace.id, role: admin.role }, process.env.AUTH_SECRET);
    const base = `${(process.env.PUBLIC_API_URL || 'https://api.messagingme.app').replace(/\/$/, '')}/tenants/${espace.id}/csm/seance`;
    const appel = async (chemin, corps) => {
      const r = await fetch(base + chemin, {
        method: 'POST', headers: { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' }, body: JSON.stringify(corps ?? {}),
        signal: AbortSignal.timeout(REQUETE_MS),
      });
      const texte = await r.text();
      let json = null;
      try { json = JSON.parse(texte); } catch { /* une réponse vide (204) ou illisible */ }
      return { statut: r.status, json };
    };
    const refuse = (quoi, r) => `${quoi} refusé (${r.statut}) : ${r.json?.error ?? 'sans détail'}`;

    // Une séance neuve : la console reprend la séance ouverte de la personne, que le banc ferme si elle a déjà servi.
    let seanceId = entree.seanceId;
    if (seanceId === null) {
      let o = await appel('', {});
      if (o.statut === 200 && o.json.seance.fil.length > 0) {
        const ancienne = o.json.seance.id;
        await appel(`/${ancienne}/fermer`, {});
        o = await appel('', {});
        // Relecture du lot 0 : une fermeture ratée rendait la même séance, au fil déjà rempli, et le banc continuait dessus.
        if (o.statut === 200 && (o.json.seance.id === ancienne || o.json.seance.fil.length > 0)) {
          return { seanceId: null, offre: espace.offre, erreur: 'la séance déjà ouverte ne s’est pas fermée : le banc ne joue pas sur un fil rempli' };
        }
      }
      if (o.statut !== 200) return { seanceId: null, offre: espace.offre, erreur: refuse('ouverture', o) };
      seanceId = o.json.seance.id;
    }
    const accords = [];
    let erreur = null;
    const m = await appel(`/${seanceId}/message`, { texte: entree.message });
    if (m.statut !== 200) erreur = refuse('message', m);
    for (let requete = 0; erreur === null; requete++) {
      if (requete >= REQUETES_MAX) { erreur = `plus de ${REQUETES_MAX} requêtes sans rendre la main`; break; }
      if (Date.now() > fin) { erreur = `le tour dépasse ${ECHEANCE_MS / 60_000} minutes : le banc le coupe`; break; }
      const p = await appel(`/${seanceId}/pas`, {});
      if (p.statut === 409 && p.json?.code === 'occupee') { await attendre(3000); continue; }
      if (p.statut !== 200) { erreur = refuse('pas', p); break; }
      const accord = p.json.seance.accord;
      if (accord) {
        accords.push({ appel_id: accord.appel_id, outil: accord.outil, raison: accord.raison ?? null, destination: accord.destination ?? null });
        const a = await appel(`/${seanceId}/accord`, { appel_id: accord.appel_id, accorde: true });
        if (a.statut !== 200) erreur = refuse('accord', a);
        continue;
      }
      if (!p.json.suite) break;
    }
    const [ligne] = await lire('select fil from csm_seances where id = $1 and tenant_id = $2 and user_id = $3', [seanceId, espace.id, admin.id]);
    return { seanceId, offre: espace.offre, fil: ligne ? ligne.fil : [], accords, erreur };
  } finally {
    await c.end();
  }
}

module.exports = { garde, signer };

if (process.argv[1] === '-' && process.argv[2] !== undefined) {
  main(process.argv[2])
    .then((sortie) => { process.stdout.write(`${JSON.stringify(sortie)}\n`); })
    .catch((e) => { process.stdout.write(`${JSON.stringify({ seanceId: null, erreur: `tour en panne : ${e.message}` })}\n`); process.exitCode = 1; });
}
