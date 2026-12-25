import { describe, it, expect, vi } from 'vitest';
import type { Pool } from 'pg';
import { PLAFOND_DOCUMENT_API, nomDuDocument, nomDuDocumentDonne, recopierDocumentDonne, recopierDocumentRecu, type DepsRecopie } from '../src/documents/recopie';
import { PLAFONDS_ENTETE, telechargerEntete, type DepsTelechargement } from '../src/api/entete-par-url';
import { PgDocumentsContact } from '../src/documents/store.pg';
import { schemaChampsGroupes } from '../src/hubspot-workflow/champs';
import type { MagasinObjets } from '../src/lib/magasin-objets';

/**
 * LA RECOPIE DU PDF PROPRE AU CONTACT (lot B1 du plan `docs/superpowers/plans/2026-11-12-pdf-par-contact-hubspot.md`).
 * 🔴 L'adresse reçue est SIGNÉE et à courte vie : elle ne s'écrit jamais sur la fiche ni au journal ; la fiche reçoit le
 * code de la copie, ou rien.
 */
const URL_SIGNEE = 'https://f.hubspotusercontent-eu1.net/hubfs/1/Madame%20CORNU%20SOPHIE-MUTAC.pdf?Expires=1&Signature=SECRET';
const PDF = Buffer.from('%PDF-1.7 contenu');
const DECLARES = [{ key: 'hs_calc_document' }, { key: 'hs_contact_firstname' }];
const recus = (document: string) => schemaChampsGroupes.parse({ contact: { firstname: 'Sophie' }, calcules: { document } });

const lireFichier: DepsRecopie['lireFichier'] = async () => null;

function deps(o: Partial<DepsRecopie> = {}) {
  const appels: string[] = [];
  const d: DepsRecopie = {
    lireFichier: o.lireFichier ?? lireFichier,
    telecharger: o.telecharger ?? (async (url) => { appels.push(`telecharger:${url}`); return { octets: PDF, mime: 'application/pdf' }; }),
    deposer: o.deposer ?? (async (e) => { appels.push(`deposer:${e.tenantId}/${e.waId}/${e.nom}`); return 'doc_abc'; }),
  };
  return { d, appels };
}

describe('nomDuDocument', () => {
  it('le nom d’origine lu dans l’adresse, décodé, sans la signature ; « document.pdf » sinon', () => {
    expect(nomDuDocument(URL_SIGNEE)).toBe('Madame CORNU SOPHIE-MUTAC.pdf');
    expect(nomDuDocument('https://exemple.fr/devis/42')).toBe('42.pdf');
    expect(nomDuDocument('https://exemple.fr/')).toBe('document.pdf');
    expect(nomDuDocument('pas une adresse')).toBe('document.pdf');
    expect(nomDuDocument('https://exemple.fr/a%2Fb%3A%22c.PDF')).toBe('abc.PDF');
  });
});

/**
 * 🔴 LES MARQUES DE SENS D'ÉCRITURE (relecture du lot B du 2026-12-18) : U+202E retourne l'affichage de ce qui le suit, et
 * « facture‹U+202E›fdp.exe » se lisait « factureexe.pdf » chez le destinataire. Le nom donné par l'appelant et celui de
 * l'adresse les perdent toutes, les onze, et rien d'autre ne change.
 */
describe('nomDuDocumentDonne : aucune marque de sens d’écriture', () => {
  const MARQUES = ['\u200e', '\u200f', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069'];

  it('🔴 le nom donné les perd toutes, une par une', () => {
    for (const m of MARQUES) {
      expect(nomDuDocumentDonne(URL_SIGNEE, `facture${m}fdp.exe`), `U+${m.codePointAt(0)?.toString(16)}`).toBe('facturefdp.exe.pdf');
    }
    expect(nomDuDocumentDonne(URL_SIGNEE, MARQUES.join(''))).toBe('Madame CORNU SOPHIE-MUTAC.pdf');
  });

  it('🔴 le nom lu dans l’adresse aussi, et un nom propre reste tel quel', () => {
    expect(nomDuDocumentDonne('https://exemple.fr/devis%E2%80%AEfdp.exe')).toBe('devisfdp.exe.pdf');
    expect(nomDuDocumentDonne(URL_SIGNEE, 'Bon de réservation 4812')).toBe('Bon de réservation 4812.pdf');
    expect(nomDuDocumentDonne(URL_SIGNEE)).toBe('Madame CORNU SOPHIE-MUTAC.pdf');
  });

  it('🔴 la recopie range le nom nettoyé', async () => {
    const { d, appels } = deps();
    await recopierDocumentDonne(d, { tenantId: 't1', waId: '336', url: URL_SIGNEE, nom: 'bon\u202efdp.exe' });
    expect(appels.filter((a) => a.startsWith('deposer:'))).toEqual(['deposer:t1/336/bonfdp.exe.pdf']);
  });
});

describe('recopierDocumentRecu', () => {
  it('🔴 l’adresse devient le CODE de la copie, rangée au numéro, avec le nom d’origine', async () => {
    const { d, appels } = deps();
    const r = await recopierDocumentRecu(d, 't1', '33600000001', recus(URL_SIGNEE), DECLARES);
    expect(r.calcules?.document).toBe('doc_abc');
    expect(r.contact).toEqual({ firstname: 'Sophie' });
    expect(appels).toEqual([`telecharger:${URL_SIGNEE}`, 'deposer:t1/33600000001/Madame CORNU SOPHIE-MUTAC.pdf']);
  });

  it('🔴 champ non déclaré dans l’espace, ou reçu vide : aucun téléchargement', async () => {
    const { d, appels } = deps();
    expect(await recopierDocumentRecu(d, 't1', '336', recus(URL_SIGNEE), [{ key: 'hs_contact_firstname' }])).toEqual(recus(URL_SIGNEE));
    expect(await recopierDocumentRecu(d, 't1', '336', recus(''), DECLARES)).toEqual(recus(''));
    const sans = schemaChampsGroupes.parse({ contact: { firstname: 'Sophie' } });
    expect(await recopierDocumentRecu(d, 't1', '336', sans, DECLARES)).toEqual(sans);
    expect(appels).toEqual([]);
  });

  it('🔴 un refus ou une panne RETIRE le champ (vide), et le journal ne porte jamais l’adresse signée', async () => {
    const lignes: string[] = [];
    const espion = vi.spyOn(console, 'error').mockImplementation((...a) => { lignes.push(a.join(' ')); });
    const espionW = vi.spyOn(console, 'warn').mockImplementation((...a) => { lignes.push(a.join(' ')); });
    const espionL = vi.spyOn(console, 'log').mockImplementation((...a) => { lignes.push(a.join(' ')); });
    try {
      const refus = deps({ telecharger: async () => ({ refus: 'le fichier n’est pas un document PDF' }) });
      expect((await recopierDocumentRecu(refus.d, 't1', '336', recus(URL_SIGNEE), DECLARES)).calcules?.document).toBe('');
      const panne = deps({ deposer: async () => { throw new Error('bucket muet'); } });
      expect((await recopierDocumentRecu(panne.d, 't1', '336', recus(URL_SIGNEE), DECLARES)).calcules?.document).toBe('');
      expect(lignes.length).toBeGreaterThanOrEqual(2);
      expect(lignes.join('\n')).not.toContain('Signature=SECRET');
      expect(lignes.join('\n')).not.toContain('hubspotusercontent');
    } finally {
      espion.mockRestore();
      espionW.mockRestore();
      espionL.mockRestore();
    }
  });
});

/**
 * LE PDF DONNÉ PAR L'API PUBLIQUE POUR UN DESTINATAIRE (plan `docs/superpowers/plans/2026-12-18-pdf-par-destinataire-api.md`).
 * 🔴 5 Mo au plus (la recopie depuis HubSpot garde 16 Mo), un refus RENDU avec son motif, et l'adresse jamais journalisée.
 */
describe('recopierDocumentDonne', () => {
  it('🔴 télécharge sous la borne de 5 Mo, range au numéro, et rend le code ; le nom donné prime, nettoyé', async () => {
    const bornes: Array<number | undefined> = [];
    const { d, appels } = deps({ telecharger: async (_url, plafond) => { bornes.push(plafond); return { octets: PDF, mime: 'application/pdf' }; } });
    expect(await recopierDocumentDonne(d, { tenantId: 't1', waId: '33600000001', url: URL_SIGNEE, nom: ' Bon de réservation 4812 ' })).toEqual({ code: 'doc_abc', nom: 'Bon de réservation 4812.pdf' });
    expect(await recopierDocumentDonne(d, { tenantId: 't1', waId: '33600000001', url: URL_SIGNEE, nom: '../../etc/passwd' })).toEqual({ code: 'doc_abc', nom: '....etcpasswd.pdf' });
    expect(await recopierDocumentDonne(d, { tenantId: 't1', waId: '33600000001', url: URL_SIGNEE })).toEqual({ code: 'doc_abc', nom: 'Madame CORNU SOPHIE-MUTAC.pdf' });
    // Un nom dont il ne reste rien une fois nettoyé : celui de l'adresse.
    expect(await recopierDocumentDonne(d, { tenantId: 't1', waId: '33600000001', url: URL_SIGNEE, nom: '///' })).toEqual({ code: 'doc_abc', nom: 'Madame CORNU SOPHIE-MUTAC.pdf' });
    expect(bornes).toEqual([PLAFOND_DOCUMENT_API, PLAFOND_DOCUMENT_API, PLAFOND_DOCUMENT_API, PLAFOND_DOCUMENT_API]);
    expect(PLAFOND_DOCUMENT_API).toBe(5 * 1024 * 1024);
    expect(appels).toEqual([
      'deposer:t1/33600000001/Bon de réservation 4812.pdf',
      'deposer:t1/33600000001/....etcpasswd.pdf',
      'deposer:t1/33600000001/Madame CORNU SOPHIE-MUTAC.pdf',
      'deposer:t1/33600000001/Madame CORNU SOPHIE-MUTAC.pdf',
    ]);
  });

  it('🔴 un refus du téléchargement est RENDU avec son motif, rien n’est rangé, et rien n’est journalisé', async () => {
    const lignes: string[] = [];
    const espions = (['error', 'warn', 'log', 'info'] as const).map((n) => vi.spyOn(console, n).mockImplementation((...a) => { lignes.push(a.join(' ')); }));
    try {
      const { d, appels } = deps({ telecharger: async () => ({ refus: 'fichier trop lourd : 5 Mo au plus pour cet en-tête' }) });
      expect(await recopierDocumentDonne(d, { tenantId: 't1', waId: '336', url: URL_SIGNEE })).toEqual({ refus: 'fichier trop lourd : 5 Mo au plus pour cet en-tête' });
      expect(appels).toEqual([]);
      expect(lignes).toEqual([]);
    } finally {
      for (const e of espions) e.mockRestore();
    }
  });

  it('🔴 un PDF de la médiathèque de l’espace : lu par son code, sans téléchargement, sous le nom de son dépôt et la même borne', async () => {
    const ADRESSE = 'https://api.messagingme.app/m/0123456789abcdefghjkmnpqrs.pdf';
    const lus: string[] = [];
    const avec = (octets: Buffer | null) => deps({ lireFichier: async (t, code) => { lus.push(`${t}/${code}`); return octets === null ? null : { bytes: octets, nom: 'Devis cuisine Durand' }; } });
    const bon = avec(PDF);
    expect(await recopierDocumentDonne(bon.d, { tenantId: 't1', waId: '336', url: ADRESSE })).toEqual({ code: 'doc_abc', nom: 'Devis cuisine Durand.pdf' });
    expect(await recopierDocumentDonne(bon.d, { tenantId: 't1', waId: '336', url: ADRESSE, nom: 'Votre devis' })).toEqual({ code: 'doc_abc', nom: 'Votre devis.pdf' });
    expect(lus).toEqual(['t1/0123456789abcdefghjkmnpqrs', 't1/0123456789abcdefghjkmnpqrs']);
    expect(bon.appels).toEqual(['deposer:t1/336/Devis cuisine Durand.pdf', 'deposer:t1/336/Votre devis.pdf']);
    // Celui d'un autre espace, une image, un PDF trop lourd : refusés avec leur motif, rien n'est téléchargé ni rangé.
    for (const [octets, refus] of [
      [null, 'ce fichier n’est pas dans la médiathèque de cet espace'],
      [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'le fichier n’est pas un document PDF'],
      [pdfDe(PLAFOND_DOCUMENT_API + 1), 'fichier trop lourd : 5 Mo au plus pour cet en-tête'],
    ] as const) {
      const { d, appels } = avec(octets);
      expect(await recopierDocumentDonne(d, { tenantId: 't1', waId: '336', url: ADRESSE })).toEqual({ refus });
      expect(appels).toEqual([]);
    }
  });

  it('une panne du rangement lève : l’appelant libère sa clé et répond en erreur', async () => {
    const { d } = deps({ deposer: async () => { throw new Error('bucket muet'); } });
    await expect(recopierDocumentDonne(d, { tenantId: 't1', waId: '336', url: URL_SIGNEE })).rejects.toThrow('bucket muet');
  });

  /** Le VRAI téléchargement gardé, avec la borne que `recopierDocumentDonne` lui passe : le transport de production. */
  const transport = (octets: Buffer): DepsTelechargement => ({
    verifier: async () => ({ ok: true }),
    fetch: (async () => new Response(new Uint8Array(octets))) as unknown as typeof fetch,
  });
  const pdfDe = (taille: number): Buffer => Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(taille - 5)]);

  it('🔴 5 Mo passent, 5 Mo plus un octet sont refusés ; sans la borne (HubSpot), le même fichier passe encore', async () => {
    const telecharger = (octets: Buffer) => (url: string, plafond?: number) => telechargerEntete(transport(octets), 'DOCUMENT', url, plafond);
    const rangés: number[] = [];
    const deposer: DepsRecopie['deposer'] = async (e) => { rangés.push(e.octets.length); return 'doc_abc'; };
    expect(await recopierDocumentDonne({ lireFichier, telecharger: telecharger(pdfDe(PLAFOND_DOCUMENT_API)), deposer }, { tenantId: 't1', waId: '336', url: URL_SIGNEE }))
      .toMatchObject({ code: 'doc_abc' });
    expect(await recopierDocumentDonne({ lireFichier, telecharger: telecharger(pdfDe(PLAFOND_DOCUMENT_API + 1)), deposer }, { tenantId: 't1', waId: '336', url: URL_SIGNEE }))
      .toEqual({ refus: 'fichier trop lourd : 5 Mo au plus pour cet en-tête' });
    expect(rangés).toEqual([PLAFOND_DOCUMENT_API]);
    // La recopie depuis HubSpot n'a pas cette borne : le plafond du format (16 Mo) reste le sien.
    expect(await telechargerEntete(transport(pdfDe(PLAFOND_DOCUMENT_API + 1)), 'DOCUMENT', URL_SIGNEE)).toMatchObject({ mime: 'application/pdf' });
    // Et une borne demandée plus haute que celle du format ne l'élargit pas.
    expect(await telechargerEntete(transport(pdfDe(PLAFONDS_ENTETE.DOCUMENT + 1)), 'DOCUMENT', URL_SIGNEE, PLAFONDS_ENTETE.DOCUMENT * 2))
      .toEqual({ refus: 'fichier trop lourd : 16 Mo au plus pour cet en-tête' });
  });

  it('pas un PDF, adresse interne : le motif du transport gardé', async () => {
    const deposer: DepsRecopie['deposer'] = async () => 'doc_abc';
    const pasPdf = (url: string, plafond?: number) => telechargerEntete(transport(Buffer.from('<html>')), 'DOCUMENT', url, plafond);
    expect(await recopierDocumentDonne({ lireFichier, telecharger: pasPdf, deposer }, { tenantId: 't1', waId: '336', url: URL_SIGNEE })).toEqual({ refus: 'le fichier n’est pas un document PDF' });
    const interne = (url: string, plafond?: number) => telechargerEntete(
      { verifier: async () => ({ ok: false, raison: 'ce nom pointe vers une adresse interne' }), fetch: (async () => { throw new Error('jamais appelé'); }) as unknown as typeof fetch },
      'DOCUMENT', url, plafond,
    );
    expect(await recopierDocumentDonne({ lireFichier, telecharger: interne, deposer }, { tenantId: 't1', waId: '336', url: URL_SIGNEE })).toEqual({ refus: 'ce nom pointe vers une adresse interne' });
  });
});

describe('PgDocumentsContact.deposer', () => {
  function fauxPool(deja: string | null) {
    const journal: string[] = [];
    const pool = {
      query: async (sql: string, params: unknown[] = []) => {
        const s = sql.replace(/\s+/g, ' ').trim();
        journal.push(s.startsWith('select') ? 'select' : `insert:${String(params[4])}`);
        if (s.startsWith('select')) return { rows: deja ? [{ code: deja }] : [], rowCount: deja ? 1 : 0 };
        return { rows: [], rowCount: 1 };
      },
    };
    return { pool: pool as unknown as Pool, journal };
  }

  it('🔴 l’objet est déposé AVANT la ligne, sous le préfixe de l’espace, et la ligne le nomme', async () => {
    const { pool, journal } = fauxPool(null);
    const magasin = { deposer: async (cle: string) => { journal.push(`objet:${cle}`); } } as unknown as MagasinObjets;
    const code = await new PgDocumentsContact(pool, magasin).deposer({ tenantId: 't1', waId: '336', nom: 'Devis.pdf', octets: PDF });
    expect(code).toMatch(/^doc_[0-9a-f]{32}$/);
    const cle = `tenants/t1/documents/${code}.pdf`;
    expect(journal).toEqual(['select', `objet:${cle}`, `insert:${cle}`]);
  });

  it('🔴 le même fichier déjà rangé (vivant, moins de 30 jours) rend son code sans rien redéposer', async () => {
    const { pool, journal } = fauxPool('doc_deja');
    const magasin = { deposer: async () => { journal.push('objet'); } } as unknown as MagasinObjets;
    expect(await new PgDocumentsContact(pool, magasin).deposer({ tenantId: 't1', waId: '336', nom: 'Devis.pdf', octets: PDF })).toBe('doc_deja');
    expect(journal).toEqual(['select']);
  });

  it('sans stockage d’objets, lève (l’appelant retire le champ)', async () => {
    const { pool } = fauxPool(null);
    await expect(new PgDocumentsContact(pool, null).deposer({ tenantId: 't1', waId: '336', nom: 'x.pdf', octets: PDF })).rejects.toThrow();
  });
});
