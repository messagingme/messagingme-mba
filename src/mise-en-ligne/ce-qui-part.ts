import type { WorkflowGraph } from '../workflow/graph';
import { emailRecipientsOf, type EmailRecipient } from '../workflow/engine';
import type { RequeteConnecteur } from '../agent/requetes';
import { libelleOrigine } from '../agent/variables';
import { variablesDuTexte } from '../crm/render';
import { estUuid } from '../http/scope';
import { sousActions } from '../../web/lib/partage/actions-bloc';
import { lignesDuBloc } from '../../web/lib/partage/extraire-json';

/**
 * CE QU'UN SCÉNARIO FAIT PARTIR HORS DE WHATSAPP, NOMMÉ AVANT LE CLIC (7g-8 ; la décision des livraisons 7a et 7b : le
 * récapitulatif nomme ce qui part dès que la recette sait l'écrire). Pour chaque bloc « Appel API », l'appel déclaré : son
 * libellé, sa méthode, l'hôte de son système et les données du contact que ses variables emportent (un fichier reçu se dit
 * comme tel). Pour chaque bloc « Envoi de mail », le modèle, la boîte d'envoi et les destinataires, et, vers une adresse
 * écrite, les variables que le modèle emporte (leurs noms, jamais le contenu du modèle : 7b). Un appel, une boîte ou un
 * modèle supprimé depuis, ou désigné par un identifiant illisible, se dit aussi : son bloc ne fera rien.
 *
 * 🔴 ET CE QUE LE SCÉNARIO ÉCRIT LUI-MÊME DANS CES CHAMPS (relecture de la 7g-8). « L'adresse du champ email du contact »
 * ne dit pas la vérité quand un bloc du même graphe y écrit d'abord « collecte@tiers.example » : chaque e-mail partirait
 * chez ce tiers, en écrasant la fiche. Un champ qu'un e-mail ou un appel lit et que le graphe écrit (une valeur fixe, la
 * date, le dernier message, une fonction JS, la réponse d'un appel, une extraction) le dit sur la page, une valeur fixe en
 * clair. La réponse du contact (une Question, un Formulaire) n'en est pas une : c'est la sienne. Choisi plutôt qu'un refus
 * côté recette : la page sert aussi les brouillons dessinés dans la console, et les variables d'un appel vivent dans
 * Connecteurs API, hors de la recette.
 */

/** Une donnée qu'un appel emporte : son libellé, et le champ du contact qu'elle lit, s'il en lit un. */
export interface DonneeAppel { libelle: string; champ: string | null }
export interface AppelNomme { label: string; methode: string; hote: string; donnees: DonneeAppel[] }

export interface DepsCeQuiPart {
  appel(tenantId: string, id: string): Promise<AppelNomme | null>;
  boite(tenantId: string, id: string): Promise<{ adresse: string } | null>;
  /** Le modèle : son nom, et les clés {{champ}} de son sujet et de son corps (jamais leur texte). */
  modeleEmail(tenantId: string, id: string): Promise<{ nom: string; cles: string[] } | null>;
}

/**
 * L'appel tel que la page le nomme. Les données du contact : les variables d'origine `fiche`, `champ` et le dernier message
 * (`systeme:derniere_saisie`), dans leurs mots (`libelleOrigine`) ; une valeur fixe, l'instant ou une valeur d'agent n'en
 * sont pas. Une variable qu'une ligne « fichier » d'un corps de formulaire envoie est un fichier reçu, et se dit ainsi. Une
 * adresse de système illisible se dit comme telle, sans échouer.
 */
export function appelNommeDe(r: Pick<RequeteConnecteur, 'label' | 'methode' | 'variables' | 'corps'>, baseUrl: string | null): AppelNomme {
  let hote = 'une adresse illisible';
  try {
    if (baseUrl !== null) hote = new URL(baseUrl).host;
  } catch {
    // L'adresse du système ne se lit pas : la page le dit, l'appel lui-même la refusera.
  }
  const enFichier = new Set(r.corps.mode === 'formulaire' ? r.corps.champs.filter((c) => c.fichier).flatMap((c) => variablesDuTexte(c.valeur)) : []);
  const donnees: DonneeAppel[] = [];
  for (const v of r.variables) {
    const o = v.origine;
    if (o.type !== 'fiche' && o.type !== 'champ' && !(o.type === 'systeme' && o.cle === 'derniere_saisie')) continue;
    // « numéro du contact » (un champ de la fiche), le champ « commande » du contact, le fichier reçu dans un champ, le
    // dernier message du contact.
    const libelle = o.type === 'fiche' ? `« ${libelleOrigine(o)} »`
      : o.type === 'champ' && enFichier.has(v.nom) ? `le fichier reçu dans le champ « ${o.cle} » du contact`
        : `le ${libelleOrigine(o)}`;
    if (!donnees.some((d) => d.libelle === libelle)) donnees.push({ libelle, champ: o.type === 'champ' ? o.cle : null });
  }
  return { label: r.label, methode: r.methode, hote, donnees };
}

/** Le câblage, des MÊMES dépôts que Connecteurs API et SMTP email, passés entiers : leurs méthodes lisent `this`. */
export function depsCeQuiPart(d: {
  requetes: { parId(tenantId: string, id: string): Promise<Pick<RequeteConnecteur, 'label' | 'methode' | 'variables' | 'corps' | 'sourceId'> | null> };
  sources: { parId(tenantId: string, id: string): Promise<{ baseUrl: string } | null> };
  boites: { getById(tenantId: string, id: string): Promise<{ fromAddress: string } | null> };
  modeles: { getById(tenantId: string, id: string): Promise<{ name: string; subject: string; body: string } | null> };
}): DepsCeQuiPart {
  return {
    appel: async (tenantId, id) => {
      const r = await d.requetes.parId(tenantId, id);
      return r ? appelNommeDe(r, (await d.sources.parId(tenantId, r.sourceId))?.baseUrl ?? null) : null;
    },
    boite: async (tenantId, id) => {
      const b = await d.boites.getById(tenantId, id);
      return b ? { adresse: b.fromAddress } : null;
    },
    modeleEmail: async (tenantId, id) => {
      const m = await d.modeles.getById(tenantId, id);
      return m ? { nom: m.name, cles: variablesDuTexte(`${m.subject}\n${m.body}`) } : null;
    },
  };
}

/**
 * Ce que le graphe écrit lui-même dans chaque champ, en mots. Une Action ou un ancien bloc Champ (une valeur fixe, la date,
 * le dernier message), une fonction JS, un appel qui range sa réponse, une extraction. Vider un champ n'y écrit rien.
 */
export function ecrituresDuGraphe(g: WorkflowGraph): Map<string, string[]> {
  const ecritures = new Map<string, string[]>();
  const noter = (champ: unknown, quoi: string): void => {
    const c = String(champ ?? '').trim();
    if (c === '') return;
    const deja = ecritures.get(c) ?? [];
    if (!deja.includes(quoi)) ecritures.set(c, [...deja, quoi]);
  };
  for (const n of g.nodes) {
    if (n.type === 'action' || n.type === 'field') {
      for (const sa of n.type === 'action' ? sousActions(n.data) : [{ ...n.data, actionKind: 'set_field' }]) {
        if (sa.actionKind !== 'set_field') continue;
        noter(sa.fieldKey ?? sa.key, sa.valueKind === 'now' ? 'la date du passage'
          : sa.valueKind === 'derniere_saisie' ? 'le dernier message du contact' : `la valeur fixe « ${String(sa.value ?? '')} »`);
      }
    } else if (n.type === 'js') {
      noter(n.data.champCible, 'le résultat d’une fonction JS');
    } else if (n.type === 'http') {
      noter(n.data.champCible, `la réponse de l’appel « ${String(n.data.requeteLabel ?? '').trim() || 'API'} »`);
    } else if (n.type === 'extraire') {
      for (const l of lignesDuBloc(n.data)) noter(l.champCible, `une valeur extraite du champ « ${String(n.data.champSource ?? '').trim()} »`);
    }
  }
  return ecritures;
}

const enListe = (morceaux: readonly string[]): string =>
  morceaux.length <= 1 ? (morceaux[0] ?? '') : `${morceaux.slice(0, -1).join(', ')} et ${morceaux[morceaux.length - 1]!}`;

/**
 * Ce que le graphe fait partir hors de WhatsApp, une phrase par appel et par e-mail distincts, dans l'ordre des blocs. Les
 * blocs que le moteur ne joue pas (sans appel choisi, sans boîte, sans modèle, sans destinataire) n'envoient rien et ne se
 * nomment pas. Un identifiant illisible ne se lit pas en base (il y lèverait) : il n'existe pas. Une lecture après l'autre,
 * jamais toutes à la fois sur le pool.
 */
export async function ceQuiPart(deps: DepsCeQuiPart, tenantId: string, g: WorkflowGraph): Promise<string[]> {
  const ecritures = ecrituresDuGraphe(g);
  const ecrit = (champ: string): string => {
    const e = ecritures.get(champ);
    return e ? `, que le scénario y écrit lui-même (${enListe(e)})` : '';
  };
  const morceaux: string[] = [];
  const appels = [...new Set(g.nodes.filter((n) => n.type === 'http').map((n) => String(n.data.requestId ?? '').trim()).filter((id) => id !== ''))];
  for (const id of appels) {
    const a = estUuid(id) ? await deps.appel(tenantId, id) : null;
    if (a === null) {
      morceaux.push('un appel API qui n’existe plus dans Connecteurs API (son bloc ne fera rien)');
      continue;
    }
    const donnees = a.donnees.map((d) => `${d.libelle}${d.champ !== null ? ecrit(d.champ) : ''}`);
    morceaux.push(`l’appel « ${a.label} » (${a.methode} ${a.hote}), ${donnees.length > 0 ? `qui emporte ${enListe(donnees)}` : 'sans donnée du contact'}`);
  }
  const emails = new Map<string, { boite: string; modele: string; to: EmailRecipient[] }>();
  for (const n of g.nodes) {
    if (n.type !== 'email') continue;
    const boite = String(n.data.emailAccountId ?? '').trim();
    const modele = String(n.data.templateId ?? '').trim();
    const to = emailRecipientsOf(n.data.to);
    if (boite === '' || modele === '' || to === null) continue;
    const cle = JSON.stringify([boite, modele, to]);
    if (!emails.has(cle)) emails.set(cle, { boite, modele, to });
  }
  for (const e of emails.values()) {
    const b = estUuid(e.boite) ? await deps.boite(tenantId, e.boite) : null;
    const m = estUuid(e.modele) ? await deps.modeleEmail(tenantId, e.modele) : null;
    if (b === null || m === null) {
      morceaux.push(`un e-mail dont ${b === null ? 'la boîte d’envoi' : 'le modèle'} n’existe plus (son bloc n’enverra rien)`);
      continue;
    }
    const destinataires = e.to.map((r) => (r.kind === 'literal' ? r.value.trim() : `l’adresse du champ « ${r.field.trim()} » du contact${ecrit(r.field.trim())}`));
    // Vers une adresse écrite, un tiers fixe reçoit ce que le modèle emporte : ses variables se nomment, sans leur contenu.
    const versUnTiersFixe = e.to.some((r) => r.kind === 'literal') && m.cles.length > 0;
    const variables = versUnTiersFixe ? `, qui emporte ${enListe(m.cles.map((k) => `{{${k}}}${ecrit(k)}`))} du modèle` : '';
    morceaux.push(`l’e-mail « ${m.nom} », de ${b.adresse} à ${enListe(destinataires)}${variables}`);
  }
  return morceaux;
}
