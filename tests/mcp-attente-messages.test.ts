import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { EntrantDuFil } from '../src/inbox/store.pg';
import {
  ATTENTES_MAX_PAR_COPIE, ATTENTES_MAX_PAR_ESPACE, DELAI_ATTENTE_MESSAGES_MS, DEPUIS_MAX_MS, MARGE_REPERE_MS, MESSAGES_MAX,
  PAS_ATTENTE_MESSAGES_MS, RAPPEL_SI_PLEIN_S, REPERE_MAX, VUS_MAX, court, creerAttenteMessages, depouiller, ecrireRepere, instantDe,
  limiteDeLecture, lireRepere, type DepsAttenteMessages, type Repere,
} from '../src/mcp/attente-messages';
import { RefusOutil } from '../src/mcp/saisie';
import { jamaisDansLaConsole, outilsDuCsmConsole } from '../src/csm/console/outils';
import { OUTILS, type DepsMcp } from '../src/mcp/outils';

const T0 = Date.parse('2026-12-27T10:00:00.000Z');
/** Comme `gen_random_uuid` : ce qui distingue deux identifiants est dans leurs premiers chiffres, ceux que le repère garde. */
const uuid = (n: number): string => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;

/** Un message entrant écrit `ms` après `T0`. */
function message(n: number, ms: number, o: Partial<EntrantDuFil> = {}): EntrantDuFil {
  return {
    id: uuid(n), metaMessageId: `wamid.${n}`, type: 'text', body: `message ${n}`, buttonPayload: null,
    createdAt: new Date(T0 + ms).toISOString(), curseur: instantDe(T0 + ms), channel: 'whatsapp',
    conversationId: uuid(900_000 + n), waId: '33600000000', contactId: null, profileName: null, controlOwner: 'app_human', ...o,
  };
}

/**
 * Une base en mémoire, lue comme `PgInboxStore.entrantsDepuis` : les messages VISIBLES écrits depuis `apres`, du plus ancien
 * au plus récent, bornés. `visibleA` : l'instant où la ligne devient visible, après sa date d'écriture si elle a traîné.
 */
function banc(lignes: Array<{ m: EntrantDuFil; visibleA: number }> = []) {
  let t = T0;
  const lectures: Array<Parameters<DepsAttenteMessages['entrantsDepuis']>[1]> = [];
  let siestes = 0;
  const deps: DepsAttenteMessages = {
    async entrantsDepuis(_tenant, o) {
      lectures.push(o);
      const borne = o.apres ?? instantDe(t);
      const vus = lignes.filter((l) => l.visibleA <= t && l.m.curseur >= borne).map((l) => l.m)
        .sort((a, b) => (`${a.curseur}|${a.id}` < `${b.curseur}|${b.id}` ? -1 : 1));
      return { maintenant: instantDe(t), messages: vus.slice(0, o.limite) };
    },
    async attendre(ms) { siestes += 1; t += ms; },
    maintenant: () => t,
  };
  return {
    deps, lectures, lignes,
    siestes: () => siestes,
    arrive: (m: EntrantDuFil, visibleA?: number) => { lignes.push({ m, visibleA: visibleA ?? Date.parse(m.createdAt) }); },
  };
}

const idsDe = (r: Record<string, unknown>): string[] => (r.messages as Array<{ message_id: string }>).map((m) => m.message_id);

describe('le repère de wait_for_messages', () => {
  /** Un repère de la bonne enveloppe (base64 et somme justes) autour d'un contenu choisi. */
  const enveloppe = (contenu: string): string => {
    const corps = Buffer.from(contenu, 'utf8').toString('base64url');
    return `w1.${corps}.${createHash('sha256').update(corps).digest('hex').slice(0, 6)}`;
  };

  it('se relit tel qu’il a été écrit, et tient dans la longueur annoncée même plein', () => {
    const r: Repere = { apres: instantDe(T0), vus: [court(uuid(1)), court(uuid(2))] };
    expect(lireRepere(ecrireRepere(r))).toEqual(r);
    expect(lireRepere(ecrireRepere({ apres: instantDe(T0), vus: [] }))).toEqual({ apres: instantDe(T0), vus: [] });
    expect(lireRepere(enveloppe(`${instantDe(T0)}|${court(uuid(7))}`))).toEqual({ apres: instantDe(T0), vus: [court(uuid(7))] });
    const plein = { apres: instantDe(T0), vus: Array.from({ length: 300 }, (_, i) => court(uuid(i))) };
    expect(ecrireRepere(plein).length).toBeLessThanOrEqual(REPERE_MAX);
    expect(lireRepere(ecrireRepere(plein))).toEqual(plein);
  });

  it('le repère ne porte que le début de chaque identifiant, là où deux identifiants diffèrent', () => {
    expect(court('3f2a9c1e-7b4d-4e6f-8a1b-0c9d8e7f6a5b')).toBe('3f2a9c1e7b4d');
    expect(court(uuid(1))).not.toBe(court(uuid(2)));
  });

  it('forgé, abîmé ou mal recopié, il est refusé sans être lu', () => {
    const bon = ecrireRepere({ apres: instantDe(T0), vus: [court(uuid(1))] });
    // Un seul caractère changé, la forme gardée : la somme ne tient plus.
    const milieu = Math.floor(bon.length / 2);
    const recopie = `${bon.slice(0, milieu)}${bon[milieu] === 'A' ? 'B' : 'A'}${bon.slice(milieu + 1)}`;
    for (const faux of [
      undefined, null, 12, '', bon.slice(3), `w2.${bon.slice(3)}`, `${bon}=`, 'w1.', `${bon}.x`, bon.slice(0, bon.lastIndexOf('.')), recopie,
      enveloppe('2026-12-27T10:00:00.000Z|'), // à la milliseconde : pas la forme rendue
      enveloppe('2026-02-30T10:00:00.000000Z|'), // un 30 février passe la forme, pas le calendrier
      enveloppe(`${instantDe(T0)}`), // sans la liste
      enveloppe(`${instantDe(T0)}|${uuid(1)}`), // l'identifiant entier n'est pas ce que le repère porte
      enveloppe(`${instantDe(T0)}|pas-un-debut`),
      enveloppe(`${instantDe(T0)}|${court(uuid(1))}|${court(uuid(2))}`),
      enveloppe(`${instantDe(T0)}|${Array.from({ length: 301 }, (_, i) => court(uuid(i))).join(',')}`),
      `w1.${'A'.repeat(REPERE_MAX)}`,
    ]) {
      expect(lireRepere(faux), String(faux).slice(0, 60)).toBeNull();
    }
  });
});

describe('depouiller : ce qui est rendu, et le repère d’après', () => {
  const maintenant = instantDe(T0 + 60_000);
  const depart: Repere = { apres: instantDe(T0), vus: [] };

  it('sans message, le repère avance jusqu’à la marge derrière l’horloge, jamais plus près', () => {
    const { nouveaux, suivant, encore } = depouiller(depart, [], maintenant);
    expect(nouveaux).toEqual([]);
    expect(encore).toBe(false);
    expect(suivant).toEqual({ apres: instantDe(T0 + 60_000 - MARGE_REPERE_MS), vus: [] });
  });

  it('ne recule jamais', () => {
    const tard: Repere = { apres: instantDe(T0 + 59_000), vus: [] };
    expect(depouiller(tard, [], maintenant).suivant.apres).toBe(tard.apres);
  });

  it('un message dans la marge est rendu, puis retenu : relu, il n’est plus rendu', () => {
    const m = message(1, 55_000);
    const premier = depouiller(depart, [m], maintenant);
    expect(premier.nouveaux).toEqual([m]);
    expect(premier.suivant.vus).toEqual([court(m.id)]);
    const second = depouiller(premier.suivant, [m], instantDe(T0 + 62_000));
    expect(second.nouveaux).toEqual([]);
    expect(second.suivant.vus).toEqual([court(m.id)]);
  });

  it('un message plus vieux que la marge sort du repère une fois rendu', () => {
    const m = message(1, 10_000);
    expect(depouiller(depart, [m], maintenant).suivant).toEqual({ apres: instantDe(T0 + 45_000), vus: [] });
  });

  it('🔴 un message devenu visible en retard, plus ancien qu’un message déjà rendu, est rendu une fois et une seule', () => {
    const recent = message(2, 58_000);
    const apresRecent = depouiller(depart, [recent], maintenant).suivant;
    // Écrit à 52 s, visible seulement maintenant (un verrou l'a retenu six secondes) : il est encore au-dessus du repère.
    const retard = message(1, 52_000);
    expect(retard.curseur >= apresRecent.apres).toBe(true);
    const lu = depouiller(apresRecent, [retard, recent], instantDe(T0 + 61_000));
    expect(lu.nouveaux).toEqual([retard]);
    expect(depouiller(lu.suivant, [retard, recent], instantDe(T0 + 62_000)).nouveaux).toEqual([]);
  });

  it('au-delà de MESSAGES_MAX, le reste attend l’appel suivant, sans perte ni doublon', () => {
    // Quatre-vingts messages anciens (hors marge), un par seconde, lus par pages comme la base les rend.
    const tous = Array.from({ length: 80 }, (_, i) => message(i + 1, i * 1_000));
    const tard = instantDe(T0 + 600_000);
    const lire = (r: Repere): EntrantDuFil[] => tous.filter((m) => m.curseur >= r.apres).slice(0, limiteDeLecture(r));
    const page1 = depouiller(depart, lire(depart), tard);
    expect(page1.nouveaux).toHaveLength(MESSAGES_MAX);
    expect(page1.encore).toBe(true);
    // Le repère s'arrête au dernier message rendu : ce qui n'a pas été rendu reste au-dessus.
    expect(page1.suivant.apres).toBe(tous[MESSAGES_MAX - 1]!.curseur);
    const page2 = depouiller(page1.suivant, lire(page1.suivant), tard);
    expect(page2.encore).toBe(false);
    expect([...page1.nouveaux, ...page2.nouveaux].map((m) => m.id)).toEqual(tous.map((m) => m.id));
  });

  it('🔴 un message déjà rendu, placé après la coupure d’une rafale arrivée en retard, n’est pas rendu une seconde fois', () => {
    // `recent` a été rendu. Puis soixante messages plus ANCIENS que lui deviennent visibles d'un coup.
    const recent = message(100, 58_000);
    const apresRecent = depouiller(depart, [recent], maintenant).suivant;
    expect(apresRecent.vus).toEqual([court(recent.id)]);
    const retard = Array.from({ length: 60 }, (_, i) => message(i + 1, 50_000 + i * 100));
    const base = [...retard, recent];
    const lire = (r: Repere): EntrantDuFil[] => base.filter((m) => m.curseur >= r.apres).slice(0, limiteDeLecture(r));
    const rendus: string[] = [];
    let r = apresRecent;
    for (let tour = 0; tour < 5; tour += 1) {
      const lu = depouiller(r, lire(r), instantDe(T0 + 61_000 + tour * 1_000));
      rendus.push(...lu.nouveaux.map((m) => m.id));
      r = lu.suivant;
      if (!lu.encore && lu.nouveaux.length === 0) break;
    }
    // Les soixante, une fois chacun, et jamais `recent` de nouveau.
    expect(rendus).toEqual(retard.map((m) => m.id));
  });

  it('en rafale, tout est rendu une fois, et le repère ne porte que les derniers identifiants', () => {
    // Cent soixante messages dans les dix dernières secondes : tous dans la marge, plus que le repère n'en porte.
    const rafale = Array.from({ length: 160 }, (_, i) => message(i + 1, 50_000 + i * 60));
    const lire = (r: Repere): EntrantDuFil[] => rafale.filter((m) => m.curseur >= r.apres).slice(0, limiteDeLecture(r));
    const rendus: string[] = [];
    let r = depart;
    for (let tour = 0; tour < 8; tour += 1) {
      const lu = depouiller(r, lire(r), maintenant);
      rendus.push(...lu.nouveaux.map((m) => m.id));
      r = lu.suivant;
      expect(r.vus.length).toBeLessThanOrEqual(VUS_MAX);
      expect(lireRepere(ecrireRepere(r))).toEqual(r);
      if (!lu.encore) break;
    }
    expect(rendus).toEqual(rafale.map((m) => m.id));
    // Le repère s'est resserré sur les derniers messages, plus près de l'horloge que la marge.
    expect(r.vus).toEqual(rafale.slice(-VUS_MAX).map((m) => court(m.id)));
    expect(r.apres).toBe(rafale[160 - VUS_MAX]!.curseur);
    expect(r.apres > instantDe(T0 + 60_000 - MARGE_REPERE_MS)).toBe(true);
  });
});

describe('wait_for_messages : l’attente', () => {
  it('sans repère, part de l’heure de la base et rend le message dès qu’il arrive', async () => {
    const b = banc();
    // Un message d'AVANT l'appel : il n'est pas rendu.
    b.arrive(message(1, -5_000));
    b.arrive(message(2, 3_000));
    const r = await creerAttenteMessages(b.deps).attendre('t1', 'cle:a', {});
    expect(b.lectures[0]).toEqual({ apres: null, limite: MESSAGES_MAX + 1, dejaRendus: [] });
    expect(b.lectures[1]!.apres).toBe(instantDe(T0));
    expect(idsDe(r)).toEqual(['wamid.2']);
    // Deux pas : le message écrit à 3 s est lu à 4 s.
    expect(b.siestes()).toBe(2);
    expect(r.more).toBe(false);
    expect(r).not.toHaveProperty('retry_after_seconds');
    expect(r.suite).toContain('reply_in_open_window');
    expect(r.messages).toEqual([{
      message_id: 'wamid.2', conversation_id: uuid(900_002), contact_id: null, contact: '33600000000', phone: '33600000000',
      channel: 'whatsapp', type: 'text', body: 'message 2', at: new Date(T0 + 3_000).toISOString(), handled_by: 'app_human',
    }]);
  });

  it('sans message, rend la main vide avant la coupure du proxy, avec un repère qui se repasse', async () => {
    const b = banc();
    const attente = creerAttenteMessages(b.deps);
    const r = await attente.attendre('t1', 'cle:a', {});
    expect(r.messages).toEqual([]);
    expect(r.suite).toMatch(/^Rien de nouveau\./);
    const duree = b.siestes() * PAS_ATTENTE_MESSAGES_MS;
    expect(duree).toBeLessThanOrEqual(DELAI_ATTENTE_MESSAGES_MS);
    expect(duree).toBeGreaterThan(DELAI_ATTENTE_MESSAGES_MS - 2 * PAS_ATTENTE_MESSAGES_MS);
    // Le repère rendu repart de la marge derrière l'horloge, et un message arrivé ensuite est rendu au second appel.
    expect(lireRepere(r.cursor)).toEqual({ apres: instantDe(T0 + duree - MARGE_REPERE_MS), vus: [] });
    // D'un pas au suivant, la lecture repart du repère d'après : elle ne relit pas ce que le précédent a dépassé.
    expect(b.lectures.at(-1)!.apres).toBe(instantDe(T0 + duree - PAS_ATTENTE_MESSAGES_MS - MARGE_REPERE_MS));
    b.arrive(message(7, duree + 1_000));
    expect(idsDe(await attente.attendre('t1', 'cle:a', { cursor: r.cursor }))).toEqual(['wamid.7']);
  });

  it('d’un appel au suivant, rien n’est perdu ni rendu deux fois, même visible en retard', async () => {
    const b = banc();
    const attente = creerAttenteMessages(b.deps);
    b.arrive(message(1, 1_000));
    const un = await attente.attendre('t1', 'cle:a', {});
    expect(idsDe(un)).toEqual(['wamid.1']);
    // Écrit à 1,5 s, visible à 7 s seulement ; un autre arrive entre-temps, à 5 s.
    b.arrive(message(2, 1_500), T0 + 7_000);
    b.arrive(message(3, 5_000));
    const deux = await attente.attendre('t1', 'cle:a', { cursor: un.cursor });
    expect(idsDe(deux)).toEqual(['wamid.3']);
    // La lecture reçoit les messages déjà rendus : la base les relit même quand un filtre les écarte désormais.
    expect(b.lectures.at(-1)!.dejaRendus).toEqual([court(uuid(1))]);
    const trois = await attente.attendre('t1', 'cle:a', { cursor: deux.cursor });
    expect(idsDe(trois)).toEqual(['wamid.2']);
    const quatre = await attente.attendre('t1', 'cle:a', { cursor: trois.cursor });
    expect(idsDe(quatre)).toEqual([]);
  });

  it('since ouvre le premier appel sur le passé, le fil et « à traiter » vont jusqu’à la lecture', async () => {
    const b = banc();
    b.arrive(message(1, -60_000, { body: null, buttonPayload: 'OUI', controlOwner: 'app_workflow', profileName: 'Marie', contactId: uuid(5) }));
    const r = await creerAttenteMessages(b.deps).attendre('t1', 'cle:a', {
      depuis: new Date(T0 - 120_000), conversationId: uuid(900_001), aTraiter: true,
    });
    expect(b.lectures[0]).toEqual({
      apres: instantDe(T0 - 120_000), limite: MESSAGES_MAX + 1, dejaRendus: [], conversationId: uuid(900_001), aTraiter: true,
    });
    expect(b.siestes()).toBe(0);
    expect(r.messages).toEqual([expect.objectContaining({ body: 'OUI', handled_by: 'app_workflow', contact: 'Marie', contact_id: uuid(5) })]);
  });

  it('refuse un repère forgé, since avec un repère, et un since hors de ses bornes, avant toute lecture', async () => {
    const b = banc();
    const attente = creerAttenteMessages(b.deps);
    const bon = ecrireRepere({ apres: instantDe(T0), vus: [] });
    for (const entree of [
      { cursor: 'w1.n-importe-quoi' },
      { cursor: bon, depuis: new Date(T0) },
      { depuis: new Date(T0 - DEPUIS_MAX_MS - 1_000) },
      { depuis: new Date('0000-01-01T00:00:00Z') },
      { depuis: new Date(T0 + 3_600_000) },
    ]) {
      await expect(attente.attendre('t1', 'cle:a', entree), JSON.stringify(entree)).rejects.toBeInstanceOf(RefusOutil);
    }
    expect(b.lectures).toEqual([]);
    // Un refus ne garde pas la place de l'accès, et la borne de since est incluse.
    expect((await attente.attendre('t1', 'cle:a', { cursor: bon })).messages).toEqual([]);
    expect((await creerAttenteMessages(banc().deps).attendre('t1', 'cle:a', { depuis: new Date(T0 - DEPUIS_MAX_MS) })).messages).toEqual([]);
  });
});

describe('wait_for_messages : les plafonds', () => {
  /** Une attente tenue ouverte : sa sieste ne finit que quand on la lâche. */
  function bancTenu() {
    const lacher: Array<() => void> = [];
    let t = T0;
    const deps: DepsAttenteMessages = {
      async entrantsDepuis() { return { maintenant: instantDe(t), messages: [] }; },
      attendre: () => new Promise<void>((resoudre) => { lacher.push(() => { t += DELAI_ATTENTE_MESSAGES_MS; resoudre(); }); }),
      maintenant: () => t,
    };
    return { deps, lacherTout: () => { for (const l of lacher.splice(0)) l(); } };
  }
  const tic = (): Promise<void> => new Promise((r) => { setImmediate(r); });

  it('une attente à la fois par accès : la seconde lit une fois et rend tout de suite', async () => {
    const b = bancTenu();
    const attente = creerAttenteMessages(b.deps);
    const premiere = attente.attendre('t1', 'cle:a', {});
    await tic();
    const seconde = await attente.attendre('t1', 'cle:a', {});
    expect(seconde.retry_after_seconds).toBe(RAPPEL_SI_PLEIN_S);
    expect(seconde.suite).toContain(`${RAPPEL_SI_PLEIN_S} secondes`);
    expect(lireRepere(seconde.cursor)).not.toBeNull();
    // Un autre accès du même espace, et le même nom d'accès dans un autre espace, attendent sans gêne.
    const autres = [attente.attendre('t1', 'cle:b', {}), attente.attendre('t2', 'cle:a', {})];
    await tic();
    b.lacherTout();
    for (const r of await Promise.all([premiere, ...autres])) expect(r).not.toHaveProperty('retry_after_seconds');
    // La place est rendue : le même accès attend de nouveau.
    const encore = attente.attendre('t1', 'cle:a', {});
    await tic();
    b.lacherTout();
    expect(await encore).not.toHaveProperty('retry_after_seconds');
  });

  it('pas plus de ATTENTES_MAX_PAR_ESPACE attentes d’un même espace : ses clés ne prennent pas toutes les places', async () => {
    const b = bancTenu();
    const attente = creerAttenteMessages(b.deps);
    const ouvertes = Array.from({ length: ATTENTES_MAX_PAR_ESPACE }, (_, i) => attente.attendre('t1', `cle:${i}`, {}));
    await tic();
    expect((await attente.attendre('t1', 'cle:de-trop', {})).retry_after_seconds).toBe(RAPPEL_SI_PLEIN_S);
    // Un espace dont l'identifiant COMMENCE par celui-ci n'est pas compté avec lui, et attend.
    const voisin = attente.attendre('t11', 'cle:0', {});
    await tic();
    b.lacherTout();
    expect(await voisin).not.toHaveProperty('retry_after_seconds');
    await Promise.all(ouvertes);
  });

  it('pas plus de ATTENTES_MAX_PAR_COPIE attentes ouvertes sur une copie, tous espaces confondus', async () => {
    const b = bancTenu();
    const attente = creerAttenteMessages(b.deps);
    const ouvertes = Array.from({ length: ATTENTES_MAX_PAR_COPIE }, (_, i) => attente.attendre(`espace-${i}`, 'cle:a', {}));
    await tic();
    const deTrop = await attente.attendre('espace-de-trop', 'cle:a', {});
    expect(deTrop.retry_after_seconds).toBe(RAPPEL_SI_PLEIN_S);
    b.lacherTout();
    await Promise.all(ouvertes);
    const apres = attente.attendre('espace-de-trop', 'cle:a', {});
    await tic();
    b.lacherTout();
    expect(await apres).not.toHaveProperty('retry_after_seconds');
  });

  it('une lecture qui échoue rend la place', async () => {
    let casse = true;
    // L'horloge avance à chaque sieste : figée, l'attente ne finirait jamais.
    let t = T0;
    const deps: DepsAttenteMessages = {
      async entrantsDepuis() {
        if (casse) throw new Error('base injoignable');
        return { maintenant: instantDe(t), messages: [] };
      },
      attendre: async (ms) => { t += ms; },
      maintenant: () => t,
    };
    const attente = creerAttenteMessages(deps);
    await expect(attente.attendre('t1', 'cle:a', {})).rejects.toThrow('base injoignable');
    casse = false;
    expect(await attente.attendre('t1', 'cle:a', {})).not.toHaveProperty('retry_after_seconds');
  });

  it('🔴 le plafond par copie reste sous le seuil qui lance la seconde copie de l’API', () => {
    const conteneur = JSON.parse(readFileSync('ops/scaleway/conteneur-api.json', 'utf8')) as {
      scaling_option: { concurrent_requests_threshold: number };
    };
    expect(ATTENTES_MAX_PAR_COPIE).toBeLessThan(conteneur.scaling_option.concurrent_requests_threshold);
    expect(ATTENTES_MAX_PAR_ESPACE).toBeLessThan(ATTENTES_MAX_PAR_COPIE);
    // La marge du repère couvre le verrou d'une migration (`lock_timeout` de 5 s), et l'attente rend la main sous 30 s.
    expect(MARGE_REPERE_MS).toBeGreaterThan(5_000);
    expect(DELAI_ATTENTE_MESSAGES_MS).toBeLessThan(30_000);
  });
});

describe('wait_for_messages : qui l’a', () => {
  it('une lecture ouverte à toutes les offres et à une clé d’API', () => {
    const outil = OUTILS.find((o) => o.nom === 'wait_for_messages')!;
    expect(outil.fonction).toBeNull();
    expect(outil.scope).toBe('mcp:read');
    expect(outil.exigePersonne).toBeUndefined();
    expect(outil.annotations.readOnlyHint).toBe(true);
    // Les bornes dites à l'IA sont celles que le code applique.
    expect(outil.description).toContain(`${DELAI_ATTENTE_MESSAGES_MS / 1000} seconds`);
    expect(outil.description).toContain(`${MESSAGES_MAX} messages`);
    expect(outil.description).toContain(`(${RAPPEL_SI_PLEIN_S})`);
    const proprietes = outil.entree.properties as Record<string, { maxLength?: number; description: string }>;
    expect(proprietes.cursor!.maxLength).toBe(REPERE_MAX);
    expect(proprietes.since!.description).toContain(`${DEPUIS_MAX_MS / 3_600_000} hours back at most`);
  });

  it('le CSM de la console ne l’a pas : son attente tiendrait le panneau', () => {
    expect(jamaisDansLaConsole('wait_for_messages')).toBe(true);
    expect(outilsDuCsmConsole()).not.toContain('wait_for_messages');
  });

  it('list_conversations ne conseille l’attente qu’à une IA : jamais au CSM de la console, qui ne l’aura pas', async () => {
    const liste = OUTILS.find((o) => o.nom === 'list_conversations')!;
    const deps = { inbox: { listConversations: async () => [] } } as unknown as DepsMcp;
    const args = { since: '2026-12-27T00:00:00+01:00' };
    expect(await liste.executer(deps, 't1', args, null, 'mcp')).toHaveProperty('tip');
    expect(await liste.executer(deps, 't1', args, null, 'csm')).not.toHaveProperty('tip');
  });
});
