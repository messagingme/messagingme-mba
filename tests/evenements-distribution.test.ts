import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { creerTravailDistribution, distribuerEvenementEspace, type DepsDistribution, type LigneEnvoi } from '../src/evenements/distribution';
import { idSignal, type Signal, type SignalComplet } from '../src/signaux/types';
import type { JobEnvoi } from '../src/evenements/envoi';
import type { PubDuMessage } from '../src/evenements/types';
import type { FiltreIa, MessagePourIa } from '../src/evenements/abonnements-ia';
import { creerEspaceFerme, type GelNumeros } from '../src/comptes/gel';

/**
 * LA DISTRIBUTION (lot 12, livraison A) : les signaux d'un espace arrivent par le bus existant ; chacun devient un
 * événement public, figé une fois, et une ligne d'envoi par adresse qui en veut.
 */
const T = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const C = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const A1 = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';
const A2 = 'd4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70';
const LE = '2026-10-08T10:00:00.000Z';

const reponse: Signal = { nom: 'em_replied', id: idSignal('em_replied', 'wamid.1'), le: LE, waId: '33611111111', canal: 'whatsapp', bouton: null, messageId: 'wamid.1' };
const lu: Signal = { nom: 'em_message_read', id: idSignal('em_message_read', 'wamid.2'), le: LE, waId: '33611111111', canal: 'whatsapp', messageId: 'wamid.2' };

const contact = { contactId: C, telephone: '+33611111111', nom: 'Claire', externalId: null, optOutWhatsapp: false, optOutRcs: false, derniereAnalyse: null };
function complet(s: Signal): SignalComplet {
  if (s.nom === 'em_message_read') return { id: s.id, le: s.le, contact, contenu: { nom: s.nom, canal: 'whatsapp', origine: 'campagne', sendId: null } };
  return { id: s.id, le: s.le, contact, contenu: { nom: 'em_replied', canal: 'whatsapp', bouton: null } };
}

const CONV = 'e5f6a7b8-c9d0-4e1f-8a2b-3c4d5e6f7081';
const pourIa: MessagePourIa = {
  messageId: 'wamid.1', conversationId: CONV, contactId: C, contact: 'Claire', telephone: '33611111111', canal: 'whatsapp',
  type: 'text', texte: 'Bonjour, mon colis ?', detenteur: 'app_human', bloque: false,
};

function banc(o: {
  adresses?: Array<{ id: string; types: string[]; ia?: FiltreIa }>; limite?: number | null; limiteIa?: number | null; verrouille?: boolean; dejaLa?: Set<string>;
  messageIa?: MessagePourIa | null; geles?: string[]; pub?: PubDuMessage; pubOuverte?: boolean; ferme?: (tenantId: string) => Promise<boolean>;
} = {}) {
  const lignes: LigneEnvoi[] = [];
  const jobs: Array<{ job: JobEnvoi; priorite: number }> = [];
  let lectures = 0;
  let lecturesIa = 0;
  let lecturesOffre = 0;
  const deps: DepsDistribution = {
    // Le rang de chacune parmi celles de son genre, dans l'ordre de la liste : ce que rend le magasin pour un espace seul.
    adresses: async () => {
      const rangs = { adresse: 0, ia: 0 };
      return (o.adresses ?? [{ id: A1, types: ['message.received'] }]).map((a) => ({
        ...a, ia: a.ia ? { filtre: a.ia, userId: `u-${a.id}` } : null, rang: a.ia ? (rangs.ia += 1) : (rangs.adresse += 1),
      }));
    },
    limiteAdresses: async () => (o.limite === undefined ? null : o.limite),
    limiteAbonnementsIa: async () => (o.limiteIa === undefined ? null : o.limiteIa),
    membreGele: async (t, u) => t === T && (o.geles ?? []).includes(u),
    messagePourIa: async () => { lecturesIa += 1; return o.messageIa === undefined ? pourIa : o.messageIa; },
    espaceVerrouille: o.ferme ?? (async () => o.verrouille ?? false),
    completer: async (_t, s) => { lectures += 1; return complet(s); },
    messageRecu: async () => ({ type: 'text', text: 'Bonjour, mon colis ?', transcription: null, pub: o.pub ?? null }),
    pubOuverte: async (t) => { lecturesOffre += 1; return t === T && (o.pubOuverte ?? false); },
    creerEnvois: async (ls) => {
      const neufs = ls.filter((l) => !o.dejaLa?.has(`${l.adresseId}:${l.evenementId}`));
      lignes.push(...neufs);
      return neufs.map((l) => ({ id: randomUUID(), type: l.type }));
    },
    enfiler: async (job, priorite) => { jobs.push({ job, priorite }); },
  };
  return { travail: creerTravailDistribution(deps), lignes, jobs, lectures: () => lectures, lecturesIa: () => lecturesIa, lecturesOffre: () => lecturesOffre };
}

describe('la distribution des signaux en événements', () => {
  it('🔴 un message reçu part avec son texte, la fiche et un identifiant stable, figé dans la ligne', async () => {
    const b = banc();
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.lignes).toHaveLength(1);
    const corps = JSON.parse(b.lignes[0]!.corps);
    expect(corps).toMatchObject({
      id: `evt_${reponse.id}`, type: 'message.received', created_at: LE, workspace_id: T,
      data: {
        contact: { id: C, phone: '+33611111111', name: 'Claire', external_id: null },
        channel: 'whatsapp', message_id: 'wamid.1', message_type: 'text', text: 'Bonjour, mon colis ?',
      },
    });
    // L'ordre des clés est celui de l'enveloppe documentée : le corps est gardé en texte, jamais réordonné.
    expect(Object.keys(corps)).toEqual(['id', 'type', 'created_at', 'workspace_id', 'data']);
    expect(b.lignes[0]).toMatchObject({ tenantId: T, adresseId: A1, contactId: C, type: 'message.received', evenementId: `evt_${reponse.id}` });
    expect(b.jobs).toEqual([{ job: { tenantId: T, envoiId: expect.any(String), tentative: 0 }, priorite: 1 }]);
  });

  it('🔴 la publicité d’un message part à partir du Solo, et jamais en Free (décision de Julien du 2026-12-29)', async () => {
    const pub: PubDuMessage = { source_id: '120212345678901234', source_type: 'ad', source_url: 'https://fb.me/x', headline: 'Offre de rentrée', ctwa_clid: 'clid-1' };
    const solo = banc({ pub, pubOuverte: true });
    await solo.travail({ tenantId: T, signaux: [reponse] });
    expect(JSON.parse(solo.lignes[0]!.corps).data.referral).toEqual(pub);

    const free = banc({ pub, pubOuverte: false });
    await free.travail({ tenantId: T, signaux: [reponse] });
    const recu = JSON.parse(free.lignes[0]!.corps).data;
    // Le message part quand même, entier : seule la publicité est tue, et le champ reste, à null.
    expect(recu).toMatchObject({ text: 'Bonjour, mon colis ?', referral: null });
    expect(free.lignes[0]!.corps).not.toContain('clid-1');
  });

  it('un message sans publicité porte un referral à null, et l’offre n’est même pas lue', async () => {
    const b = banc({ pubOuverte: true });
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(JSON.parse(b.lignes[0]!.corps).data.referral).toBeNull();
    expect(b.lecturesOffre()).toBe(0);
  });

  it('🔴 seules les adresses abonnées au type reçoivent, et un type que personne ne veut n’est même pas relu', async () => {
    const b = banc({ adresses: [{ id: A1, types: ['message.received'] }, { id: A2, types: ['message.read', 'message.received'] }] });
    await b.travail({ tenantId: T, signaux: [lu] });
    expect(b.lignes.map((l) => l.adresseId)).toEqual([A2]);
    expect(b.jobs[0]!.priorite).toBe(0);

    const personne = banc({ adresses: [{ id: A1, types: ['contact.opted_out'] }] });
    await personne.travail({ tenantId: T, signaux: [lu, reponse] });
    expect(personne.lignes).toEqual([]);
    expect(personne.lectures()).toBe(0);
  });

  it('🔴 au-delà de l’offre, les adresses les plus récentes sont gelées : les plus anciennes reçoivent', async () => {
    const b = banc({ adresses: [{ id: A1, types: ['message.received'] }, { id: A2, types: ['message.received'] }], limite: 1 });
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.lignes.map((l) => l.adresseId)).toEqual([A1]);
  });

  it('🔴 un événement déjà distribué (Meta redélivre, job rejoué) n’est pas renvoyé', async () => {
    const b = banc({ dejaLa: new Set([`${A1}:evt_${reponse.id}`]) });
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.jobs).toEqual([]);
  });

  it('un espace verrouillé ne distribue rien', async () => {
    const b = banc({ verrouille: true });
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.lignes).toEqual([]);
  });

  it('🔴 un espace gelé (comptes à plusieurs numéros) ne distribue rien, comme un espace suspendu : ni ligne, ni job', async () => {
    const gel: GelNumeros = { horsOffre: async (t) => (t === T ? { limite: 'numeros', max: 1, offre: 'base', rang: 1 } : null) };
    const gele = banc({ ferme: creerEspaceFerme({ verrouille: async () => false, gel }) });
    await gele.travail({ tenantId: T, signaux: [reponse] });
    expect(gele.lignes).toEqual([]);
    expect(gele.jobs).toEqual([]);
    // Le même espace, que sa formule couvre : il distribue.
    const servi = banc({ ferme: creerEspaceFerme({ verrouille: async () => false, gel: { horsOffre: async () => null } }) });
    await servi.travail({ tenantId: T, signaux: [reponse] });
    expect(servi.lignes).toHaveLength(1);
    // Un espace suspendu reste fermé, et son gel n'est pas lu.
    const ferme = creerEspaceFerme({ verrouille: async () => true, gel: { horsOffre: async () => { throw new Error('non lu'); } } });
    expect(await ferme(T)).toBe(true);
  });

  it('🔴 le gel se lit sur le RANG de l’adresse dans le compte, pas sur sa place dans la liste de l’espace (comptes, lot 2)', async () => {
    // La seule adresse de ce numéro est la troisième du compte (les deux premières sont à un autre numéro) : sous une
    // limite de deux, elle ne reçoit pas ; sous une limite de trois, si.
    const lignes: LigneEnvoi[] = [];
    const deps = (limite: number) => ({
      adresses: async () => [{ id: A1, types: ['template.status_changed'], ia: null, rang: 3 }],
      limiteAdresses: async () => limite, espaceVerrouille: async () => false,
      creerEnvois: async (ls: readonly LigneEnvoi[]) => { lignes.push(...ls); return ls.map((l) => ({ id: randomUUID(), type: l.type })); }, enfiler: async () => {},
    });
    const ev = { id: 'evt_rang', type: 'template.status_changed' as const, le: LE, data: {} };
    expect(await distribuerEvenementEspace(deps(2), T, ev)).toBe(0);
    expect(lignes).toEqual([]);
    expect(await distribuerEvenementEspace(deps(3), T, ev)).toBe(1);
  });

  it('un job hors contrat lève', async () => {
    await expect(banc().travail({ tenantId: T, signaux: [] })).rejects.toThrow(/payload invalide/);
  });
});

/** Une IA connectée abonnée aux messages (0395) : la même file, un autre corps, sa propre limite. */
describe('la distribution à une IA abonnée', () => {
  const IA1 = 'f6a7b8c9-d0e1-4f2a-9b3c-4d5e6f708192';
  const IA2 = '07b8c9d0-e1f2-4a3b-8c4d-5e6f70819203';
  const types = ['message.received'];

  it('🔴 l’application du client reçoit l’enveloppe du webhook, l’IA le corps du protocole, pour le même événement', async () => {
    const b = banc({ adresses: [{ id: A1, types }, { id: IA1, types, ia: {} }] });
    await b.travail({ tenantId: T, signaux: [reponse] });
    const parAdresse = new Map(b.lignes.map((l) => [l.adresseId, JSON.parse(l.corps)]));
    expect(Object.keys(parAdresse.get(A1))).toEqual(['id', 'type', 'created_at', 'workspace_id', 'data']);
    expect(parAdresse.get(IA1)).toEqual({
      eventId: `evt_${reponse.id}`, name: 'message.received', timestamp: LE, cursor: null,
      data: {
        message_id: 'wamid.1', conversation_id: CONV, contact_id: C, contact: 'Claire', phone: '33611111111', channel: 'whatsapp',
        type: 'text', body: 'Bonjour, mon colis ?', handled_by: 'app_human',
      },
    });
    expect(b.lignes.find((l) => l.adresseId === IA1)).toMatchObject({ contactId: C, evenementId: `evt_${reponse.id}`, type: 'message.received' });
    expect(b.jobs).toHaveLength(2);
  });

  it('🔴 une IA seule : ni la fiche ni la limite des adresses ne sont lues, et un autre événement ne lit rien', async () => {
    const b = banc({ adresses: [{ id: IA1, types, ia: {} }], limite: 0 });
    await b.travail({ tenantId: T, signaux: [lu, reponse] });
    expect(b.lignes.map((l) => l.adresseId)).toEqual([IA1]);
    expect(b.lectures()).toBe(0);
    expect(b.lecturesIa()).toBe(1);
  });

  it('un espace sans abonnement ne relit pas le message une seconde fois', async () => {
    const b = banc();
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.lecturesIa()).toBe(0);
  });

  it('🔴 la limite de l’offre gèle les abonnements les plus récents, sans toucher aux adresses du client ; zéro les ferme tous', async () => {
    const deux = [{ id: A1, types }, { id: IA1, types, ia: {} }, { id: IA2, types, ia: {} }];
    const un = banc({ adresses: deux, limite: 1, limiteIa: 1 });
    await un.travail({ tenantId: T, signaux: [reponse] });
    expect(un.lignes.map((l) => l.adresseId).sort()).toEqual([A1, IA1].sort());
    const ferme = banc({ adresses: deux, limiteIa: 0 });
    await ferme.travail({ tenantId: T, signaux: [reponse] });
    expect(ferme.lignes.map((l) => l.adresseId)).toEqual([A1]);
  });

  it('🔴 le filtre d’une conversation, un contact bloqué, un message disparu : rien ne part à l’IA', async () => {
    const filtre = banc({ adresses: [{ id: IA1, types, ia: { conversation_id: CONV } }, { id: IA2, types, ia: { conversation_id: A2 } }] });
    await filtre.travail({ tenantId: T, signaux: [reponse] });
    expect(filtre.lignes.map((l) => l.adresseId)).toEqual([IA1]);
    for (const messageIa of [{ ...pourIa, bloque: true }, null]) {
      const b = banc({ adresses: [{ id: IA1, types, ia: {} }], messageIa });
      await b.travail({ tenantId: T, signaux: [reponse] });
      expect(b.lignes).toEqual([]);
      expect(b.jobs).toEqual([]);
    }
  });

  it('🔴 l’IA d’un membre au-delà des places de l’offre ne reçoit plus rien, les autres si', async () => {
    const b = banc({ adresses: [{ id: IA1, types, ia: {} }, { id: IA2, types, ia: {} }], geles: [`u-${IA1}`] });
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.lignes.map((l) => l.adresseId)).toEqual([IA2]);
  });

  it('🔴 une conversation née avant sa fiche (premier message RCS) : la fiche se retrouve par le numéro, et son effacement emportera la ligne', async () => {
    const b = banc({ adresses: [{ id: IA1, types, ia: {} }], messageIa: { ...pourIa, contactId: null, contact: '33611111111' } });
    await b.travail({ tenantId: T, signaux: [reponse] });
    expect(b.lignes[0]!.contactId).toBe(C);
    expect(JSON.parse(b.lignes[0]!.corps).data).toMatchObject({ contact_id: C, contact: 'Claire' });
  });

  it('🔴 un événement d’espace (un template, un agent) ne part jamais à une IA abonnée aux messages', async () => {
    const lignes: LigneEnvoi[] = [];
    const n = await distribuerEvenementEspace({
      adresses: async () => [{ id: A1, types: ['template.status_changed'], ia: null, rang: 1 }, { id: IA1, types: ['template.status_changed'], ia: { filtre: {}, userId: 'u1' }, rang: 1 }],
      limiteAdresses: async () => null, espaceVerrouille: async () => false,
      creerEnvois: async (ls) => { lignes.push(...ls); return ls.map((l) => ({ id: randomUUID(), type: l.type })); }, enfiler: async () => {},
    }, T, { id: 'evt_x', type: 'template.status_changed', le: LE, data: {} });
    expect(n).toBe(1);
    expect(lignes.map((l) => l.adresseId)).toEqual([A1]);
  });
});
