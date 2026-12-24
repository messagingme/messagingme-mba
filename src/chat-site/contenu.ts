import { carouselButtonHandle } from '../../web/lib/partage/carousel-handle';
import { boutonDeListe, boutonsDeReponse, lignesDeListe } from '../meta/client';
import type { TemplateButton } from '../meta/templates';
import type { AffichageDuModele } from '../workflow/envois-bloc';

/**
 * LE MESSAGE TEL QUE LE PANNEAU DU SITE L'AFFICHE (`conversation_messages.contenu`, migration 0375). Sur WhatsApp, Meta
 * garde la forme du message et l'affiche ; sur le site, c'est nous. Écrit pour les seuls messages `site` ; `body` garde le
 * texte, que lisent l'Inbox et l'agent IA.
 *
 * Les identifiants sont ceux de WhatsApp (`btn:<i>`, `row:<i>`, `card:<c>:btn:<b>`) : un appui rend au parcours la même
 * réponse, quel que soit le canal.
 */
export interface ContenuDuSite {
  texte: string;
  /** L'en-tête TEXTE d'un modèle. */
  titre?: string;
  fichier?: FichierDuSite;
  /** Le pied de page d'un modèle. */
  pied?: string;
  boutons?: BoutonDuSite[];
  liste?: { bouton: string; lignes: { id: string; titre: string; description?: string }[] };
  /** Les cartes d'un modèle carousel. */
  cartes?: { texte: string; fichier: FichierDuSite; boutons: BoutonDuSite[] }[];
  /** Ce que LUI a joint, relu dans son fil : le panneau le nomme, il ne le sert pas. */
  joint?: { type: string; nom?: string };
}

/**
 * Un fichier envoyé au visiteur, par l'adresse où NOUS le lisons (la médiathèque, une adresse du client, le visuel d'un
 * modèle chez Meta). 🔴 Jamais donnée telle quelle au navigateur : une vidéo ou un PDF de la médiathèque ne se servent pas
 * publiquement, et l'adresse d'un visuel de Meta expire.
 */
export interface FichierDuSite { type: 'image' | 'video' | 'document'; adresse: string; nom?: string }

/** Une réponse (elle porte son identifiant), un lien (il s'ouvre, rien ne revient au parcours) ou un formulaire à remplir (le sien). */
export type BoutonDuSite = { texte: string; id: string } | { texte: string; lien: string } | { texte: string; formulaire: string };

/** Un message et ses boutons de réponse, coupés et numérotés comme sur WhatsApp. */
export const contenuAvecReponses = (texte: string, boutons: readonly { text: string }[], fichier?: FichierDuSite): ContenuDuSite => ({
  texte, ...(fichier ? { fichier } : {}), boutons: boutonsDeReponse(boutons).map((b) => ({ id: b.id, texte: b.title })),
});

/** Une question et son menu, coupés et numérotés comme sur WhatsApp ; sans ligne remplie, la question seule. */
export function contenuDeQuestion(texte: string, libelle: string, rows: readonly { title: string; description?: string }[]): ContenuDuSite {
  const lignes = lignesDeListe(rows).map((l) => ({ id: l.id, titre: l.title, ...(l.description ? { description: l.description } : {}) }));
  return lignes.length === 0 ? { texte } : { texte, liste: { bouton: boutonDeListe(libelle), lignes } };
}

const tousLesBoutons = (contenu: ContenuDuSite): BoutonDuSite[] => [...(contenu.boutons ?? []), ...(contenu.cartes ?? []).flatMap((c) => c.boutons)];

/** Le texte de la réponse que ce message propose sous cet identifiant (un bouton, une ligne) ; null : il ne la propose pas. */
export function reponseDe(contenu: ContenuDuSite, id: string): string | null {
  for (const b of tousLesBoutons(contenu)) if ('id' in b && b.id === id) return b.texte;
  return contenu.liste?.lignes.find((l) => l.id === id)?.titre ?? null;
}

/** Les formulaires que ce message propose de remplir, par leur identifiant. */
export const formulairesDe = (contenu: ContenuDuSite): string[] => tousLesBoutons(contenu).flatMap((b) => ('formulaire' in b ? [b.formulaire] : []));

/** Un paramètre d'un composant d'envoi, tel que `buildTemplateComponents` (`src/meta/template-components.ts`) le pose. */
type Media = { id?: string; filename?: string };
type Composant = {
  type: string; sub_type?: string; index?: string;
  parameters?: { type: string; text?: string; image?: Media; video?: Media; document?: Media }[];
};

/** Le fichier d'un composant `header`, dont l'identifiant est ici une adresse (`creerEnvoisDuSite`). */
function fichierDuComposant(c: Composant | undefined): FichierDuSite | null {
  const p = c?.parameters?.[0];
  for (const type of ['image', 'video', 'document'] as const) {
    const media = p?.[type];
    if (media?.id) return { type, adresse: media.id, ...(media.filename ? { nom: media.filename } : {}) };
  }
  return null;
}

/** Le refus d'une réponse qui n'est pas un texte (pièce jointe, message au format de Meta) : le panneau ne l'affiche pas encore. */
export const PHRASE_FORMAT_DU_SITE = 'dans le chat du site, seul un texte peut partir pour l’instant';

/**
 * Un modèle WhatsApp rendu en message ordinaire : son texte et ses boutons, avec les valeurs de CET envoi. Elles se lisent
 * dans les composants que le bloc a préparés pour Meta, par le même code : ce que WhatsApp afficherait est ce qui s'affiche,
 * et ce que Meta refuserait (une variable sans valeur) est refusé ici aussi. Une valeur blanche s'efface avec l'espace qui la
 * précède : « Bonjour {{1}}, » se lit « Bonjour, » chez un visiteur qui n'a pas dit son nom.
 */
export function contenuDuModele(modele: AffichageDuModele, components: readonly unknown[]): ContenuDuSite | { refus: string } {
  // Notre seul constructeur les a écrits (`buildTemplateComponents`) : jamais un contenu venu du dehors.
  const composants = components as readonly Composant[];
  const valeurs = composants.find((c) => c.type === 'body')?.parameters?.map((p) => p.text ?? '') ?? [];
  const suffixes = new Map(composants.filter((c) => c.sub_type === 'url').map((c) => [Number(c.index), c.parameters?.[0]?.text ?? '']));

  let manque = false;
  const remplir = (texte: string, valeur: (n: number) => string | undefined): string =>
    texte.replace(/( ?)\{\{\s*(\d+)\s*\}\}/g, (_jeton: string, avant: string, n: string) => {
      const v = valeur(Number(n));
      if (v === undefined) manque = true;
      return v?.trim() ? avant + v : '';
    });
  const sansValeur = (): undefined => undefined;
  const boutons = (liste: readonly Partial<TemplateButton>[], id: (i: number) => string, suffixe: (i: number) => string | undefined): BoutonDuSite[] =>
    liste.map((b, i) => {
      const texte = b.text ?? '';
      if (b.type === 'URL') return { texte, lien: remplir(b.url ?? '', () => suffixe(i)) };
      return b.type === 'FLOW' ? { texte, formulaire: String(b.flowId ?? '') } : { texte, id: id(i) };
    });

  const cartes = modele.carousel?.cards ?? [];
  // Lu comme une réponse rapide (`TemplateSummary.boutonsNonRelus`) : l'afficher ainsi ferait répondre au lieu d'appeler.
  if (modele.boutonsNonRelus) return { refus: 'le chat du site n’affiche pas un de ses boutons (appel, code à copier ou catalogue)' };

  const fichier = fichierDuComposant(composants.find((c) => c.type === 'header'));
  const premiers = boutons(modele.buttons ?? [], (i) => `btn:${i}`, (i) => suffixes.get(i));
  const contenu: ContenuDuSite = {
    texte: remplir(modele.body, (n) => valeurs[n - 1]),
    ...(modele.headerText ? { titre: remplir(modele.headerText, sansValeur) } : {}),
    ...(fichier ? { fichier } : {}),
    ...(modele.footer ? { pied: modele.footer } : {}),
    ...(premiers.length > 0 ? { boutons: premiers } : {}),
    ...(cartes.length > 0 ? {
      cartes: cartes.map((c, i) => ({
        texte: c.body ?? '',
        fichier: { type: c.mediaFormat === 'VIDEO' ? 'video' as const : 'image' as const, adresse: c.mediaUrl ?? '' },
        boutons: boutons(c.buttons ?? [], (j) => carouselButtonHandle(i, j), sansValeur),
      })),
    } : {}),
  };
  return manque ? { refus: 'il manque la valeur d’une variable' } : contenu;
}
