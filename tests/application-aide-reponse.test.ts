import { describe, expect, it } from 'vitest';
import { CHAMP_ETAT, PHRASE_INCONNU, creerAideEnReponse, numeroMontre, phraseDeConnexion } from '../src/application/aide-reponse';
import type { SuiviAide } from '../src/application/aide-connexion';
import { avecFichesDAide } from '../src/aide/pour-l-agent';
import type { DepotAide, FicheAide } from '../src/aide/fiches';
import type { FicheTrouvee, KnowledgeStore } from '../src/agent/knowledge';
import { ETAPES_FENETRE } from '../web/lib/partage/parcours-connexion';
import { ACTIONS_JOURNAL } from '../web/lib/partage/actions-journal';

/** L'ESPACE D'AIDE ET SON AGENT (2026-12-23) : l'état de la connexion relu à chaque message, la capture, les fiches d'aide. */
const AIDE = 'bbbbbbbb-0000-4000-8000-000000000009';
const T = 'aaaaaaaa-0000-4000-8000-000000000001';
const MAINTENANT = new Date('2026-12-23T10:00:00Z');
const suivi = (o: Partial<SuiviAide> = {}): SuiviAide => ({
  tenantId: T, etape: 'numero.fenetre_annulee', ecran: 'QR', code: null, at: new Date(MAINTENANT.getTime() - 20 * 60_000), ...o,
});

function monter(o: { relie?: boolean | 'panne'; vision?: boolean; fini?: boolean } = {}) {
  const gestes: unknown[] = [];
  const aide = creerAideEnReponse({
    espace: AIDE,
    aides: { suivi: async (...a) => { gestes.push(['suivi', ...a]); return suivi(); } },
    numeroRelie: async (t) => { if (o.relie === 'panne') throw new Error('base muette'); gestes.push(['relie', t]); return o.relie === true; },
    finiChezMeta: async (t) => (o.fini && t === T ? MAINTENANT : null),
    ecrireChamps: async (...a) => { gestes.push(['champs', ...a]); },
    lireCapture: o.vision === false ? null : async (t, m) => { gestes.push(['capture', t, m.id, m.legende]); },
    maintenant: () => MAINTENANT,
  });
  return { aide, gestes };
}
const recu = { waId: '33612345678', id: 'app:c:WA1', legende: 'ici', image: { cle: 'aa', chemin: '/x' } };

describe('ce que l’agent sait de la connexion', () => {
  it('🔴 la dernière étape dans les mots du journal, l’écran, le code de Meta ; relié, c’est fini', () => {
    const p = phraseDeConnexion({ ...suivi({ code: '#3441072' }), relie: false, finiChezMeta: false }, MAINTENANT);
    expect(p).toContain('n’est pas encore relié');
    expect(p).toContain('il y a 20 min');
    expect(p).toContain('écran QR, code d’erreur #3441072');
    expect(p).not.toContain('numero.');
    expect(phraseDeConnexion({ ...suivi(), relie: true, finiChezMeta: false }, MAINTENANT)).toBe('Son numéro est relié : la connexion est finie.');
    expect(phraseDeConnexion({ ...suivi({ etape: null, at: null }), relie: false, finiChezMeta: false }, MAINTENANT)).toContain('Aucune étape récente');
    // Chaque étape de fenêtre a ses mots : sinon l'agent lirait un identifiant technique, et pourrait le répéter.
    for (const e of ETAPES_FENETRE) expect(ACTIONS_JOURNAL[e]?.[0], e).toBeTruthy();
  });

  it('🔴 à chaque message, l’état se relit et va sur la fiche de l’espace d’aide, puis la capture se lit', async () => {
    const m = monter({ relie: true });
    await m.aide.preparer(suivi(), recu);
    expect(m.gestes).toEqual([
      ['relie', T], ['champs', AIDE, '33612345678', { [CHAMP_ETAT]: 'Son numéro est relié : la connexion est finie.' }],
      ['capture', AIDE, 'app:c:WA1', 'ici'],
    ]);
  });

  it('🔴 tout est fait chez Meta : la fiche dit de rouvrir la page, quelle que soit la dernière étape', async () => {
    const m = monter({ fini: true });
    await m.aide.preparer(suivi(), { ...recu, image: null });
    expect(m.gestes).toContainEqual(['champs', AIDE, '33612345678', { [CHAMP_ETAT]: expect.stringMatching(/tout est fait du côté de Meta.*rouvrir la page de connexion/) }]);
    // Relié entre-temps, c'est fini : l'annonce ne dit plus rien.
    expect(phraseDeConnexion({ ...suivi(), relie: true, finiChezMeta: true }, MAINTENANT)).toBe('Son numéro est relié : la connexion est finie.');
  });

  it('🔴 rien ne lève : l’état illisible n’empêche ni la capture ni la réponse', async () => {
    const m = monter({ relie: 'panne' });
    await expect(m.aide.preparer(suivi(), recu)).resolves.toBeUndefined();
    expect(m.gestes).toEqual([['capture', AIDE, 'app:c:WA1', 'ici']]);
    const sansVision = monter({ vision: false });
    await sansVision.aide.preparer(suivi(), recu);
    expect(sansVision.gestes.map((g) => (g as string[])[0])).toEqual(['relie', 'champs']);
  });

  it('au-delà de trente jours, on ne sait plus : la fiche le dit au lieu de garder un vieil état', async () => {
    const m = monter();
    await m.aide.preparer(suivi({ tenantId: null, etape: null }), { ...recu, image: null });
    expect(m.gestes).toEqual([['champs', AIDE, '33612345678', { [CHAMP_ETAT]: expect.stringContaining('trop ancienne') }]]);
  });
});

describe('qui écrit en premier', () => {
  it('🔴 rien de son compte n’est lu ni deviné : la fiche dit de lui demander, et sa capture se lit', async () => {
    const m = monter({ relie: true });
    await m.aide.preparer(null, recu);
    expect(m.gestes).toEqual([['champs', AIDE, '33612345678', { [CHAMP_ETAT]: PHRASE_INCONNU }], ['capture', AIDE, 'app:c:WA1', 'ici']]);
  });
});

describe('le numéro montré dans le panneau d’aide', () => {
  class Comptes {
    lus = 0;
    constructor(private readonly statut: string | null) {}
    async parEspace(t: string) {
      this.lus += 1;
      expect(t).toBe(AIDE);
      return this.statut === null ? null : { numero: '33612345678', statut: this.statut } as never;
    }
  }
  const lire = (o: { statut?: string | null; agence?: unknown; espaceAide?: string | null; de?: string } = {}) => {
    const comptes = new Comptes(o.statut === undefined ? 'relie' : o.statut);
    return { comptes, numero: numeroMontre({ espaceAide: o.espaceAide === undefined ? AIDE : o.espaceAide, agence: async () => (o.agence ?? null) as never, comptes }, o.de ?? T) };
  };

  it('le téléphone relié se montre, prêt à lire, y compris à une agence', async () => {
    expect(await lire().numero).toBe('+33 6 12 34 56 78');
    expect(await lire({ agence: { role: 'agence' } }).numero).toBe('+33 6 12 34 56 78');
  });

  it('🔴 un téléphone débranché, ou jamais relié, ne se montre pas : personne n’y répondrait', async () => {
    for (const statut of ['deconnecte', 'en_attente', null]) expect(await lire({ statut }).numero, String(statut)).toBeNull();
  });

  it('🔴 rien chez le marchand d’une agence, ni dans l’espace d’aide, ni l’aide éteinte : le compte n’est pas même lu', async () => {
    for (const o of [{ agence: { role: 'marchand', nom: 'A' } }, { de: AIDE }, { espaceAide: null }]) {
      const l = lire(o);
      expect(await l.numero).toBeNull();
      expect(l.comptes.lus).toBe(0);
    }
  });
});

describe('les fiches d’aide dans la connaissance', () => {
  const sienne: FicheTrouvee = { id: 'f1', titre: 'Tarifs', corps: 'x', sourceUrl: 'https://exemple.fr/tarifs', termesTrouves: 1, couverture: 1, proximiteTitre: 0 };
  const fiche: FicheAide = { id: 'f1', cle: 'numero', titre: 'Relier son numéro', corps: 'y', ecran: null, termesTrouves: 2, couverture: 0.5, proximiteTitre: 0.1, similarite: 0.8 };
  class Propres implements KnowledgeStore {
    private readonly fiches = [sienne];
    async chercher() { return this.fiches; }
    async chercherParVecteur() { return this.fiches; }
  }
  class Aide implements DepotAide {
    lus = 0;
    private readonly fiches = [fiche];
    async chercher() { this.lus += 1; return this.fiches; }
    async chercherParVecteur() { this.lus += 1; return this.fiches; }
  }

  it('🔴 l’espace d’aide trouve les siennes ET celles du bot, sous des identifiants qui ne se confondent pas', async () => {
    const s = avecFichesDAide(new Propres(), new Aide(), AIDE);
    for (const r of [await s.chercher(AIDE, 'a1', 'relier', 3), await s.chercherParVecteur!(AIDE, 'a1', [1], 3)]) {
      expect(r.map((f) => [f.id, f.titre])).toEqual([['f1', 'Tarifs'], ['aide:f1', 'Relier son numéro']]);
    }
  });

  it('🔴 aucun autre espace ne les reçoit, et la table d’aide n’est pas même lue ; éteinte, le magasin d’origine', async () => {
    const aide = new Aide();
    const propres = new Propres();
    const s = avecFichesDAide(propres, aide, AIDE);
    expect(await s.chercher(T, 'a1', 'relier', 3)).toEqual([sienne]);
    expect(await s.chercherParVecteur!(T, 'a1', [1], 3)).toEqual([sienne]);
    expect(aide.lus).toBe(0);
    expect(avecFichesDAide(propres, aide, null)).toBe(propres);
  });
});
