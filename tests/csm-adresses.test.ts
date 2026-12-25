import { describe, expect, it } from 'vitest';
import { raisonDAccord, sortVersUneAdresse, type EntreeFil } from '../src/csm/console/fil';
import { jamaisDansLaConsole } from '../src/csm/console/outils';
import { OUTILS } from '../src/mcp/outils';

/**
 * 🔴 UNE ADRESSE DONNÉE AU CSM N'EST PAS OUVERTE SANS ACCORD (parité des deux CSM, lot 9). La séance lit du texte de tiers :
 * une injection pourrait faire sortir des données par l'adresse qu'elle dicte. Les outils qui ouvrent une adresse étaient
 * une liste tenue à la main, et l'aperçu d'une FAQ y manquait. Ce test parcourt les schémas du catalogue : toute entrée qui reçoit une
 * adresse fait dire à l'appel qu'il sort, ou elle est exemptée ici, avec sa raison, lue dans l'outil.
 */

const ADRESSE = 'https://exemple.fr/fichier.pdf';

interface Schema {
  type?: unknown; properties?: Record<string, Schema>; items?: Schema; oneOf?: Schema[]; anyOf?: Schema[]; allOf?: Schema[];
  additionalProperties?: unknown; pattern?: string; format?: string; enum?: unknown[]; description?: string;
}

/** Une entrée qui reçoit une adresse : par son nom, son motif, son format, ou ce que sa description en dit. */
const recoitUneAdresse = (nom: string, s: Schema): boolean => s.enum === undefined && (
  /(?:^|_)(?:url|uri|site|website|link|lien|adresse|address|domain|domaine|host|hote|endpoint)$/i.test(nom) || /(?:Url|Uri)$/.test(nom)
  || /http/i.test(s.pattern ?? '') || s.format === 'uri' || /\bhttps?\b|\burl\b/i.test(s.description ?? ''));

interface Entree { chemin: string; bati: (v: unknown) => Record<string, unknown>; opaque: boolean }

/** Toutes les entrées d'un schéma qui reçoivent une adresse, à tout niveau, et des arguments qui ne portent que chacune. */
function entrees(s: Schema, chemin: readonly string[] = [], bati: (v: unknown) => unknown = (v) => v): Entree[] {
  const sorties: Entree[] = [];
  for (const [nom, p] of Object.entries(s.properties ?? {})) {
    const ici = [...chemin, nom];
    const poser = (v: unknown): unknown => bati({ [nom]: v });
    const types = [p.type].flat();
    const opaque = types.includes('object') && p.properties === undefined && p.oneOf === undefined && p.anyOf === undefined;
    const feuille = opaque || types.includes('string') || (types.includes('array') && [p.items?.type].flat().includes('string'));
    if (feuille && recoitUneAdresse(nom, p)) sorties.push({ chemin: ici.join('.'), bati: poser as Entree['bati'], opaque });
    sorties.push(...entrees(p, ici, poser));
  }
  if (s.items) sorties.push(...entrees(s.items, [...chemin, '[]'], (v) => bati([v])));
  for (const v of [...(s.oneOf ?? []), ...(s.anyOf ?? []), ...(s.allOf ?? [])]) sorties.push(...entrees(v, chemin, bati));
  if (typeof s.additionalProperties === 'object' && s.additionalProperties !== null) {
    sorties.push(...entrees(s.additionalProperties as Schema, [...chemin, '*'], (v) => bati({ x: v })));
  }
  return sorties;
}

/** Les objets que le schéma ne détaille pas : où l'adresse s'y écrit, telle que l'outil la lit. */
const OBJETS_OPAQUES: Record<string, (v: unknown) => unknown> = {
  'create_scenario entree': (v) => ({ message: { texte: 'Bonjour', fichier: { url: v } } }),
  'update_scenario entree': (v) => ({ message: { texte: 'Bonjour', fichier: { url: v } } }),
};

const RCS = ['content.suggestions.[].url', 'content.card.mediaUrl', 'content.card.suggestions.[].url', 'content.cards.[].mediaUrl', 'content.cards.[].suggestions.[].url'];
/**
 * Quatre écritures ouvrent bien leur adresse (un fichier téléchargé), sans accord à elles : la règle commune les fait attendre
 * dès qu'un texte de tiers est en contexte, seul cas où l'adresse peut venir d'une injection. Un accord de plus se redemanderait
 * à chaque retouche d'un scénario qui envoie déjà un fichier d'ailleurs, et son refus empêcherait le suivi de le corriger.
 */
const PAR_LA_REGLE_COMMUNE = 'une écriture : l’accord après une lecture de tiers la retient déjà';
/** Les adresses qui ne font pas dire que l'appel sort, avec la raison lue dans l'outil. */
const EXEMPTEES: ReadonlyArray<{ outils: string[]; chemins: string[]; raison: string }> = [
  { outils: ['create_scenario', 'update_scenario'], chemins: ['entree'], raison: PAR_LA_REGLE_COMMUNE },
  { outils: ['create_template'], chemins: ['template.components.[].example.header_url'], raison: PAR_LA_REGLE_COMMUNE },
  { outils: ['send_template_to_contact'], chemins: ['document_url'], raison: PAR_LA_REGLE_COMMUNE },
  { outils: ['create_widget', 'update_widget'], chemins: ['avatarUrl'], raison: 'enregistrée ; seul le navigateur du visiteur la charge' },
  {
    outils: ['create_template', 'update_template'], chemins: ['template.components.[].buttons.[].url'],
    raison: 'le lien d’un bouton, remis à Meta tel quel : il s’ouvre au clic du contact',
  },
  {
    outils: ['create_connector_system', 'update_connector_system'], chemins: ['base_url', 'oauth.token_url'],
    raison: 'enregistrée ; la joindre est l’essai (`test_connector_system`, dit sortant), et la changer passe par la page du oui',
  },
  { outils: ['create_rcs_message', 'update_rcs_message'], chemins: RCS, raison: 'enregistrée dans la bibliothèque ; rien ne part avant un envoi' },
  { outils: ['prepare_channel_post'], chemins: ['image_url'], raison: 'gardée avec le post ; rien ne la lit avant la page du oui' },
  { outils: ['simulate_scenario'], chemins: ['reponses.[].clic'], raison: 'le texte d’un bouton, dans un essai à blanc qui n’envoie rien' },
  { outils: ['create_template'], chemins: ['document_from_field'], raison: 'la clé d’un champ de la fiche, jamais une adresse' },
  {
    // Un modèle peut y lire l'adresse du PDF de chaque contact (plan du 2026-12-25) : l'envoi l'ouvre, par le téléchargement gardé.
    outils: ['set_contact_field'], chemins: ['value'],
    raison: 'la valeur d’un champ, écrite sur la fiche ; seul un scénario mis en ligne au oui peut l’ouvrir, à l’envoi',
  },
  { outils: ['update_meta_agent_business_info'], chemins: ['contact_info.address'], raison: 'une adresse postale' },
];
const exemptee = (nom: string, chemin: string): boolean => EXEMPTEES.some((e) => e.outils.includes(nom) && e.chemins.includes(chemin));

const TROUVEES = (OUTILS as ReadonlyArray<{ nom: string; entree?: Schema }>).filter((o) => !jamaisDansLaConsole(o.nom))
  .flatMap((o) => entrees(o.entree ?? {}).map((e) => ({ nom: o.nom, ...e })));
const args = (e: (typeof TROUVEES)[number], v: unknown): Record<string, unknown> =>
  e.bati(e.opaque ? OBJETS_OPAQUES[`${e.nom} ${e.chemin}`]!(v) : v);

describe('🔴 toute adresse que le CSM peut donner à un outil', () => {
  it('fait dire que l’appel sort, ou elle est exemptée avec sa raison', () => {
    expect(TROUVEES.length).toBeGreaterThan(20);
    // Un objet non détaillé qui parle d'adresse : dire ici où elle s'y écrit, sinon rien ne le vérifie.
    expect(TROUVEES.filter((e) => e.opaque).map((e) => `${e.nom} ${e.chemin}`).filter((c) => !Object.hasOwn(OBJETS_OPAQUES, c))).toEqual([]);
    const fautes = TROUVEES.filter((e) => !exemptee(e.nom, e.chemin) && !sortVersUneAdresse(e.nom, args(e, ADRESSE)))
      .map((e) => `${e.nom} reçoit une adresse (${e.chemin}) sans être dit sortant : l’ouvre-t-il ? Oui : OUTILS_QUI_SORTENT ou `
        + 'SORTENT_PAR_UNE_URL, dans src/csm/console/fil.ts. Non : une exemption ici, avec sa raison.');
    expect(fautes).toEqual([]);
  });

  it('chaque exemption est une entrée du catalogue, et l’appel qui ne porte qu’elle ne sort pas', () => {
    for (const { outils, chemins, raison } of EXEMPTEES) {
      expect(raison.length).toBeGreaterThan(15);
      for (const nom of outils) for (const chemin of chemins) {
        const e = TROUVEES.find((x) => x.nom === nom && x.chemin === chemin);
        expect(e, `${nom} ${chemin}`).toBeDefined();
        expect(sortVersUneAdresse(nom, args(e!, ADRESSE)), `${nom} ${chemin}`).toBe(false);
      }
    }
  });

  it('attend l’accord ; les écritures exemptées par la règle commune l’attendent bien après une lecture de tiers', () => {
    const sorties = TROUVEES.filter((e) => !exemptee(e.nom, e.chemin));
    expect(sorties.length).toBeGreaterThanOrEqual(6);
    for (const e of sorties) {
      // L'import d'une FAQ remplace aussi : une seule raison, dont la phrase dit les deux.
      expect(raisonDAccord(e.nom, [], args(e, ADRESSE)), `${e.nom} ${e.chemin}`).toBe(e.nom === 'import_meta_agent_faq' ? 'ecrasement' : 'sortie');
      // L'accord montre l'argument `url` : une adresse ailleurs y manquerait (un essai de connecteur montre celle du système).
      if (!e.nom.startsWith('test_connector_')) expect(e.chemin, e.nom).toBe('url');
    }
    const lu = [{
      id: 'o1', role: 'outil', appel_id: 'a1', outil: 'get_messages', etat: 'fait', resultat: 'Message du contact', ecran: null, erreur: false,
      emmener: null, montrer: null, rendez_vous: null, le: '2026-12-22T10:00:00.000Z',
    }] as EntreeFil[];
    for (const e of TROUVEES.filter((x) => EXEMPTEES.some((y) => y.raison === PAR_LA_REGLE_COMMUNE && y.outils.includes(x.nom) && y.chemins.includes(x.chemin)))) {
      expect(raisonDAccord(e.nom, lu, args(e, ADRESSE)), e.nom).toBe('ecriture_apres_lecture');
    }
  });
});

describe('🔴 un outil qui ne sort que si l’appel donne une adresse', () => {
  const DEUX = ['preview_meta_agent_faq_import', 'import_meta_agent_faq'];

  it('sans adresse (absente ou nulle), rien ne sort ; une valeur illisible compte comme une adresse', () => {
    for (const nom of DEUX) {
      for (const a of [{ csv: 'question,answer' }, { csv: 'x', url: null }]) expect(sortVersUneAdresse(nom, a), nom).toBe(false);
      for (const url of [ADRESSE, '', 42, {}, 'pas une adresse']) expect(sortVersUneAdresse(nom, { url }), `${nom} ${JSON.stringify(url)}`).toBe(true);
    }
  });
});
