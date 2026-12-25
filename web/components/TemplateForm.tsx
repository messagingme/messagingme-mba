'use client';

import { useEffect, useRef, useState } from 'react';
import { CompteurCaracteres } from '@/components/CompteurCaracteres';
import { caracteresRestants, enClair, LIMITES_TEMPLATE } from '@/lib/template-limites';
import { WhatsAppPreview } from '@/components/WhatsAppPreview';
import { FlowBuilder } from '@/components/FlowBuilder';
import {
  useTemplateBody, TemplateBodyField, TemplateVariableExamples, labelForSource, unmappedVariablesMessage,
  FieldPicker, type DonneeDuSelecteur, type FieldOption,
} from '@/components/TemplateBodyField';
import { exempleUrl } from '@/lib/champs-url';
import { analyserChampsUrl, CLE_PANIER_SHOPIFY, type AnalyseChampsUrl } from '@/lib/partage/champs-url';
import { adresseDuBoutonPanier } from '@/lib/partage/shopify-messages';
import { customFieldsOnly } from '@/lib/fields';
import { listFlows, createTemplate, updateTemplate, uploadMedia, uploadMediaDepuisMediatheque, getTemplateHints, type TemplateSummary, type TemplateButtonInput, type TemplateHeaderInput, type FlowSummary, type TemplateParamHint, type CreateTemplateInput } from '@/lib/api';
import { resizeToDataUrl, fileToDataUrl } from '@/lib/image';
import { isSendableButtonUrl } from '@/lib/partage/button-url';
import { publiesChezMeta } from '@/lib/partage/formulaire-chez-meta';
import { useLocale, useT } from '@/lib/i18n';
import { balise } from '@/lib/locale';
import { categorieTemplate } from '@/lib/format';
import { META_TEMPLATE_LANGUAGES } from '@/lib/partage/langues-modeles';
import { DUREES_VALIDITE, DUREE_PAR_DEFAUT, dureeAffichee, dureeValide, libelleDuree, type CategorieModele } from '@/lib/partage/duree-validite';
import { inputCls } from '@/lib/ui';
import { ListeManques } from '@/components/ListeManques';
import { Field } from '@/components/Field';
import { Bouton } from '@/components/Bouton';
import { Icone } from '@/components/Icone';
import { ChoixMediatheque } from '@/components/ChoixMediatheque';
import { rangerDansLaMediatheque } from '@/lib/depot-mediatheque';

/**
 * Formulaire de creation (et d'edition) d'un template Meta.
 *
 * Extrait tel quel de `web/app/templates/page.tsx`, sans retouche de logique, pour etre reutilise depuis
 * l'ecran Campagne : on y cree un template sans quitter la campagne en cours. Le corps et ses variables
 * vivent dans `TemplateBodyField` : le formulaire CAROUSEL s'en sert aussi, à l'identique.
 */

/** Ce qu'un template neuf renvoie a l'appelant. `status` vaut PENDING chez Meta : il n'est PAS envoyable. */
export interface CreatedTemplate { name: string; language: string; status: string }

/**
 * Le formulaire POUR UN BLOC DU CONSTRUCTEUR (menu « Scénario », lot 3) : il CRÉE toujours un nouveau template (jamais
 * d'édition chez Meta, qui le renverrait en revue sous une modification par 24 h), sans nom (le serveur le génère), sans
 * en-tête image, vidéo ni document (ils se créent dans Contenu > Templates). L'hôte soumet par la route du bloc.
 */
export interface FormulairePourUnBloc {
  /**
   * `variablesDuBloc` : les sources `variable` (une donnée de l'événement d'une automation), aux positions du corps
   * envoyé. Un template ne peut pas les porter (le serveur les refuse dans `paramHints`, 400) : elles restent sur le bloc.
   */
  soumettre(input: Omit<CreateTemplateInput, 'name'>, variablesDuBloc: TemplateParamHint[]): Promise<void>;
  /** Les sources choisies dans le bloc (`node.data.variables`), qui recouvrent celles du template, position par position. */
  sourcesDuBloc?: TemplateParamHint[];
  /** Un bloc d'un scénario Shopify : les données de son événement, en tête du sélecteur de variable. */
  donneesEvenement?: readonly DonneeDuSelecteur[];
  /** Le domaine de la boutique d'un scénario Shopify : « Lien du panier » y pose l'adresse entière du bouton. */
  domaineBoutique?: string;
}

export function TemplateForm({ tenantId, onCreated, initial, duplique, colonneEtroite = false, pourUnBloc }: {
  tenantId: string;
  onCreated: (created?: CreatedTemplate) => void;
  initial?: TemplateSummary;
  /** Monté dans un bloc du constructeur (`ModeleDuBloc`) : voir `FormulairePourUnBloc`. Absent, rien ne change. */
  pourUnBloc?: FormulairePourUnBloc;
  /**
   * DUPLICATION : le formulaire part PRÉ-REMPLI d'un template existant, mais il CRÉE. C'est un troisième mode,
   * distinct de l'édition : nom et langue redeviennent modifiables (Meta ne permet pas deux templates de même
   * nom et langue), et l'envoi passe par la création. Sans cette distinction, `initial` valait « je modifie ».
   */
  duplique?: boolean;
  /**
   * 🔴 CE FORMULAIRE EST RENDU DANS UNE COLONNE, PAS SUR UNE PAGE : l'aperçu passe SOUS les champs au lieu
   * de se mettre à côté.
   *
   * Julien, le 2026-09-08 : « selon la taille de l'écran, la miniature du template passe au-dessus des cases
   * à remplir, c'est illisible ». MESURÉ dans la campagne, où ce formulaire vit dans une demi-page : l'aperçu
   * prend 300 px FIXES, et ce qui reste au formulaire est **26 px à 1280, 101 px à 1440, 181 px à 1600,
   * 341 px à 1920**. Le champ « Nom » y était littéralement inutilisable.
   *
   * ⚠️ POURQUOI UN DRAPEAU ET PAS UN POINT DE RUPTURE. Les points de rupture de Tailwind lisent la largeur de
   * l'ÉCRAN, jamais celle du conteneur : à 1280 px, la page Templates dispose de ~900 px et veut ses deux
   * colonnes, la campagne de 345 px et n'en veut qu'une. Même écran, besoins opposés : aucune media query ne
   * peut les distinguer.
   *
   * ⚠️ ET PAS UNE REQUÊTE DE CONTENEUR non plus, qui serait pourtant l'outil juste. `container-type` implique
   * `contain: layout`, ce qui fait du conteneur le bloc de référence des descendants `position: fixed`. Or le
   * sélecteur de variables (`TemplateBodyField`) pose un voile `fixed inset-0` pour se fermer au clic
   * extérieur : il cesserait de couvrir la page, et cliquer à côté ne le fermerait plus. Tailwind 3.4 n'a de
   * toute façon pas le greffon, et l'ajouter pour un besoin ferait dériver la stack.
   */
  colonneEtroite?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  // Un bloc crée toujours : « Modifier ce template » part de l'existant, comme une duplication.
  const isEdit = !!initial && !duplique && !pourUnBloc;
  const [name, setName] = useState(duplique && initial ? `${initial.name}_copie` : initial?.name ?? '');
  const [category, setCategory] = useState<'MARKETING' | 'UTILITY'>((initial?.category?.toUpperCase() as 'MARKETING' | 'UTILITY') ?? 'MARKETING');
  // Durée de validité (plan du 2026-10-14) : celle lue chez Meta, ou le défaut. Une copie la reprend aussi.
  // 🔴 Seulement pour une catégorie marketing ou utilitaire : un modèle d'AUTHENTIFICATION (la liste de Meta en
  // contient) n'a pas de durées proposées, et les lire faisait planter la page au clic sur « Modifier » ou « Dupliquer ».
  const categorieTtl: CategorieModele | null = category === 'MARKETING' || category === 'UTILITY' ? category : null;
  const [ttl, setTtl] = useState<number>(() => {
    const c = initial?.category?.toUpperCase();
    return dureeAffichee(c === 'UTILITY' ? 'UTILITY' : 'MARKETING', initial?.ttlSecondes);
  });
  const changerCategorie = (c: CategorieModele): void => {
    setCategory(c);
    // Une durée qui ne vaut pas pour la nouvelle catégorie (Meta la refuserait) revient au défaut.
    setTtl((d) => (dureeValide(c, d) ? d : DUREE_PAR_DEFAUT[c]));
  };
  const [language, setLanguage] = useState(initial?.language ?? 'fr');
  // Corps + variables (chips, sélecteur de champ, exemples, indices) : logique PARTAGÉE avec le carousel.
  const bodyState = useTemplateBody(tenantId, { ...(initial?.body ? { body: initial.body } : {}), ...(initial?.example ? { example: initial.example } : {}) });
  const { body } = bodyState;
  const [buttons, setButtons] = useState<TemplateButtonInput[]>(initial?.buttons ?? []);
  // En-tête : en édition seuls les templates à en-tête TEXTE (ou sans) sont éditables (média non re-téléchargeable).
  const [headerType, setHeaderType] = useState<'none' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT'>(initial?.headerFormat === 'TEXT' ? 'TEXT' : 'none');
  // En-tête Document : '' = le fichier d'exemple part à tous ; une clé = le PDF de la fiche de chaque contact (lot B3b).
  const [docDepuisChamp, setDocDepuisChamp] = useState('');
  const [headerText, setHeaderText] = useState(initial?.headerText ?? '');
  const [headerHandle, setHeaderHandle] = useState('');
  const [headerFileName, setHeaderFileName] = useState('');
  // Source affichable (object URL) du média choisi -> vrai visuel dans l'aperçu (l'upload ne renvoie qu'un handle
  // Meta opaque, non affichable). Gérée via une ref pour révoquer l'ancienne URL (pas de fuite mémoire).
  const [headerPreviewUrl, setHeaderPreviewUrl] = useState('');
  const headerPreviewRef = useRef<string>('');
  const [headerUploading, setHeaderUploading] = useState(false);
  // La médiathèque ouverte pour l'en-tête (2026-11-13) : un fichier déjà déposé, au lieu d'un fichier du poste.
  const [mediathequeOuverte, setMediathequeOuverte] = useState(false);
  // La cause d'un rangement refusé dans la médiathèque (l'en-tête, lui, est bien parti chez Meta) ; vide sinon.
  const [headerNonRange, setHeaderNonRange] = useState<string | null>(null);
  const [footer, setFooter] = useState(initial?.footer ?? '');
  const headerFileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [pubFlows, setPubFlows] = useState<FlowSummary[]>([]);
  const [creatingFlow, setCreatingFlow] = useState(false);
  const hasFlow = buttons.some((b) => b.type === 'FLOW');
  // Le champ « Lien » d'un bouton : quel sélecteur de champ est ouvert, et où est le curseur de chaque adresse.
  const [urlPicker, setUrlPicker] = useState<number | null>(null);
  const urlRefs = useRef<Record<number, HTMLInputElement | null>>({});
  /**
   * Ce qu'une adresse peut porter : Prénom, Nom, Téléphone, puis les champs perso. Le même sélecteur que le corps, mais
   * il insère `{cle}` en accolades SIMPLES : Meta ne voit jamais ce champ, notre redirection le remplit au clic avec la
   * fiche de celui qui clique (`web/lib/champs-url.ts`).
   */
  const urlFieldOptions: FieldOption[] = [
    // Un bloc d'un scénario Shopify (2026-11-20) : le lien du panier de celui qui clique, retrouvé par notre redirection.
    // Seulement dans le scénario du panier abandonné, le seul dont l'événement porte un lien de panier.
    ...(pourUnBloc?.donneesEvenement?.some((d) => d.cle === 'checkout_url')
      ? [{ source: { type: 'field', key: CLE_PANIER_SHOPIFY }, label: t('Lien du panier (Shopify)', 'Cart link (Shopify)'), group: 'evenement' } satisfies FieldOption]
      : []),
    { source: { type: 'field', key: 'prenom' }, label: t('Prénom', 'First name'), group: 'base' },
    { source: { type: 'field', key: 'nom' }, label: t('Nom', 'Name'), group: 'base' },
    { source: { type: 'field', key: 'telephone' }, label: t('Téléphone', 'Phone'), group: 'base' },
    ...customFieldsOnly(bodyState.userFields).map((f): FieldOption => ({ source: { type: 'field', key: f.key }, label: f.label, fieldType: f.type, group: 'custom' })),
  ];

  /** Insère `{cle}` à la position du curseur de l'adresse du bouton `i`, puis y remet le curseur. */
  function insererChampUrl(i: number, opt: FieldOption) {
    const cle = opt.source.key ?? '';
    const el = urlRefs.current[i];
    const url = buttons[i]?.url ?? '';
    const debut = el?.selectionStart ?? url.length;
    const fin = el?.selectionEnd ?? debut;
    const jeton = `{${cle}}`;
    // Le lien du panier remplace l'adresse ENTIÈRE quand la boutique est connue : son hôte doit être celui de la boutique.
    const domaine = pourUnBloc?.domaineBoutique;
    const adresse = cle === CLE_PANIER_SHOPIFY && domaine ? adresseDuBoutonPanier(domaine) : url.slice(0, debut) + jeton + url.slice(fin);
    setButtons(buttons.map((x, j) => (j === i ? { ...x, url: adresse } : x)));
    setUrlPicker(null);
    requestAnimationFrame(() => {
      const champ = urlRefs.current[i];
      if (!champ) return;
      champ.focus();
      const fin = cle === CLE_PANIER_SHOPIFY && domaine ? adresse.length : debut + jeton.length;
      champ.setSelectionRange(fin, fin);
    });
  }

  /** Pourquoi les champs de cette adresse sont refusés, en clair, ou `null`. Les clés inconnues, le serveur les nomme. */
  function refusChampsUrl(a: AnalyseChampsUrl, rang: number): string | null {
    if (a.ok) return null;
    switch (a.raison) {
      case 'avant_le_chemin':
        return t(`l’adresse du bouton ${rang} : un champ du contact ne peut se trouver qu’après le nom du site (après « / »)`, `the address of button ${rang}: a contact field can only come after the site name (after "/")`);
      case 'accolade':
        return t(`l’adresse du bouton ${rang} : une accolade n’a pas sa paire (un champ s’écrit {cle})`, `the address of button ${rang}: a brace has no match (a field is written {key})`);
      case 'champ_vide':
        return t(`l’adresse du bouton ${rang} : un champ vide {}`, `the address of button ${rang}: an empty field {}`);
      case 'cle_mal_formee':
        return t(`l’adresse du bouton ${rang} : ${a.jeton ?? ''} n’est pas un champ du contact`, `the address of button ${rang}: ${a.jeton ?? ''} is not a contact field`);
      case 'variable_meta':
        return t(`l’adresse du bouton ${rang} : un champ du contact ne peut pas accompagner une variable {{1}}`, `the address of button ${rang}: a contact field cannot sit next to a {{1}} variable`);
    }
  }

  useEffect(() => {
    listFlows(tenantId)
      .then(({ flows }) => setPubFlows(publiesChezMeta(flows)))
      .catch(() => setPubFlows([]));
  }, [tenantId]);

  // Restauration des indices variable->champ à l'ÉDITION (chips + re-save). Les champs du sélecteur, eux,
  // sont chargés par `useTemplateBody`.
  useEffect(() => {
    if (!initial) return;
    let alive = true;
    getTemplateHints(tenantId, initial.name, initial.language)
      .then(({ hints }) => {
        // Dans un bloc, les choix du bloc recouvrent ceux du template, position par position : le nouveau template part
        // avec les variables que le bloc envoyait vraiment.
        const sources = [...hints.filter((h) => !(pourUnBloc?.sourcesDuBloc ?? []).some((b) => b.position === h.position)), ...(pourUnBloc?.sourcesDuBloc ?? [])];
        if (!alive || sources.length === 0) return;
        bodyState.setVarSources((prev) => {
          const next = [...prev];
          for (const h of sources) next[h.position - 1] = { source: h.source, label: labelForSource(h.source, bodyState.userFields, t) };
          return next;
        });
      })
      .catch(() => { /* indices indisponibles : les chips restent en {{n}}, le formulaire marche */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, initial, t, bodyState.userFields]);

  function buildHeader(): TemplateHeaderInput | undefined {
    if (headerType === 'TEXT') return headerText.trim() ? { format: 'TEXT', text: headerText.trim() } : undefined;
    if (headerType === 'IMAGE' || headerType === 'VIDEO' || headerType === 'DOCUMENT') return headerHandle ? { format: headerType, handle: headerHandle } : undefined;
    return undefined;
  }

  // Vide le média du header (handle + nom + aperçu) et révoque l'object URL courant. Appelé au changement de type
  // d'en-tête et après soumission.
  function clearHeaderMedia() {
    if (headerPreviewRef.current) URL.revokeObjectURL(headerPreviewRef.current);
    headerPreviewRef.current = '';
    setHeaderPreviewUrl('');
    setHeaderHandle('');
    setHeaderFileName('');
    setHeaderNonRange(null);
  }
  // Révoque l'object URL au démontage (pas de fuite).
  useEffect(() => () => { if (headerPreviewRef.current) URL.revokeObjectURL(headerPreviewRef.current); }, []);

  async function onHeaderFile(file: File | undefined) {
    if (!file) return;
    setHeaderUploading(true);
    setError(null);
    setHeaderNonRange(null);
    try {
      // Image : resize canvas (léger). Vidéo : brut en base64 (pas de resize, capé côté serveur à 16 Mo).
      const dataUrl = headerType === 'VIDEO' || headerType === 'DOCUMENT' ? await fileToDataUrl(file) : await resizeToDataUrl(file, 1024, 0.85);
      // Une image ou une vidéo se range AUSSI dans la médiathèque, pour la retrouver (2026-11-28) ; le PDF d'un en-tête
      // Document n'est qu'un exemple pour la validation de Meta, il n'y entre pas.
      const [{ handle }, nonRange] = await Promise.all([
        uploadMedia(tenantId, dataUrl),
        headerType === 'DOCUMENT' ? Promise.resolve(null) : rangerDansLaMediatheque(tenantId, dataUrl, file.name),
      ]);
      setHeaderNonRange(nonRange);
      setHeaderHandle(handle);
      setHeaderFileName(file.name);
      // Aperçu local (object URL, léger) : montre le vrai média dans la miniature. Révoque l'ancien d'abord.
      const preview = URL.createObjectURL(file);
      if (headerPreviewRef.current) URL.revokeObjectURL(headerPreviewRef.current);
      headerPreviewRef.current = preview;
      setHeaderPreviewUrl(preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Upload du média impossible', 'Media upload failed'));
    } finally {
      setHeaderUploading(false);
    }
  }

  /**
   * L'en-tête pris dans la médiathèque (demande de Julien du 2026-11-13) : le serveur lit le fichier dans l'espace et le
   * dépose chez Meta, comme un fichier du poste. Une image se montre dans l'aperçu par son adresse publique ; une vidéo ou
   * un PDF n'en ont pas, l'aperçu garde alors son cadre.
   */
  async function onHeaderMediatheque(adresse: string) {
    if (headerType !== 'IMAGE' && headerType !== 'VIDEO' && headerType !== 'DOCUMENT') return;
    setHeaderUploading(true);
    setError(null);
    setHeaderNonRange(null);
    try {
      const { handle, nom } = await uploadMediaDepuisMediatheque(tenantId, adresse, headerType);
      setHeaderHandle(handle);
      setHeaderFileName(nom ?? t('Fichier de la médiathèque', 'Media library file'));
      if (headerPreviewRef.current) URL.revokeObjectURL(headerPreviewRef.current);
      headerPreviewRef.current = '';
      setHeaderPreviewUrl(headerType === 'IMAGE' ? adresse : '');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Upload du média impossible', 'Media upload failed'));
    } finally {
      setHeaderUploading(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    setOk(null);
    try {
      // Canonicalisation des variables (renumérotation 1..N contiguë, exemples et indices réalignés) : même
      // fonction que le carousel, donc mêmes règles chez Meta.
      const canon = bodyState.canonicalize();
      // Toute variable {{n}} doit être rattachée à un champ via « Variable » : tapée à la main, elle
      // partirait vide à l'envoi et se ferait rejeter par Meta.
      if (canon.unmapped.length > 0) {
        setError(unmappedVariablesMessage(canon.unmapped, t));
        setBusy(false);
        return;
      }
      const canonBody = canon.body;
      const example = canon.example;
      // Une source `variable` (une donnée Shopify du bloc) n'entre jamais dans les indices du template : le serveur les
      // refuse (400 sur « Modifier ce template »). Elle reste sur le bloc, qui seul la lit à l'envoi.
      const paramHints: TemplateParamHint[] = canon.paramHints.filter((h) => h.source.type !== 'variable');
      const variablesDuBloc: TemplateParamHint[] = canon.paramHints.filter((h) => h.source.type === 'variable');
      const header = buildHeader();
      const foot = footer.trim() || undefined;
      // 🔴 Le défaut n'envoie rien : un modèle dont on ne touche pas la durée part comme avant. Seule exception, l'édition
      // d'un modèle qui avait une autre durée : il faut alors envoyer le défaut pour l'effacer chez Meta.
      const ttlAvant = isEdit ? initial?.ttlSecondes : undefined;
      const envoyerTtl = categorieTtl !== null && (ttl !== DUREE_PAR_DEFAUT[categorieTtl] || (ttlAvant !== undefined && ttlAvant !== ttl));
      if (isEdit && initial) {
        // name/language immuables : on édite le template résolu par son nom+langue côté serveur.
        await updateTemplate(tenantId, initial.name, {
          language: initial.language,
          category,
          body: canonBody,
          ...(header ? { header } : {}),
          ...(foot ? { footer: foot } : {}),
          ...(example ? { example } : {}),
          ...(buttons.length > 0 ? { buttons } : {}),
          ...(paramHints.length > 0 ? { paramHints } : {}),
          ...(envoyerTtl ? { ttlSecondes: ttl } : {}),
        });
        setOk(t('Modifications envoyées. Le template repasse en validation Meta.', 'Changes sent. The template goes back to Meta for review.'));
        onCreated();
        return;
      }
      if (pourUnBloc) {
        // Le bloc : le serveur nomme le template, l'hôte soumet par la route du bloc puis ferme le formulaire.
        await pourUnBloc.soumettre({
          category,
          language,
          body: canonBody,
          ...(header ? { header } : {}),
          ...(foot ? { footer: foot } : {}),
          ...(example ? { example } : {}),
          ...(buttons.length > 0 ? { buttons } : {}),
          ...(paramHints.length > 0 ? { paramHints } : {}),
          ...(envoyerTtl ? { ttlSecondes: ttl } : {}),
        }, variablesDuBloc);
        return;
      }
      // Nom normalisé une seule fois : c'est LUI que Meta connaît, donc lui qu'on remonte à l'appelant.
      // Le recalculer ailleurs ferait diverger le nom affiché du nom réel dès qu'un caractère est filtré.
      const metaName = name.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
      const res = await createTemplate(tenantId, {
        name: metaName,
        category,
        language,
        body: canonBody,
        ...(header ? { header } : {}),
        ...(foot ? { footer: foot } : {}),
        ...(example ? { example } : {}),
        ...(buttons.length > 0 ? { buttons } : {}),
        ...(paramHints.length > 0 ? { paramHints } : {}),
        ...(envoyerTtl ? { ttlSecondes: ttl } : {}),
        ...(headerType === 'DOCUMENT' && docDepuisChamp !== '' ? { enteteDepuisChamp: docDepuisChamp } : {}),
      });
      setOk(`${t('Template soumis (statut', 'Template submitted (status')} : ${res.status}). ${t('Il passe en revue Meta.', 'It goes through Meta review.')}`);
      setName('');
      bodyState.reset();
      setButtons([]);
      setHeaderType('none');
      setHeaderText('');
      setDocDepuisChamp('');
      clearHeaderMedia();
      setFooter('');
      if (categorieTtl !== null) setTtl(DUREE_PAR_DEFAUT[categorieTtl]);
      onCreated({ name: metaName, language, status: res.status });
    } catch (err) {
      setError(err instanceof Error ? err.message : isEdit ? t('Modification impossible', 'Update failed') : t('Création impossible', 'Creation failed'));
    } finally {
      setBusy(false);
    }
  }

  const urlKo = (b: { type: string; url?: string }): boolean => b.type === 'URL' && (b.url ?? '').trim() !== ''
    && (!isSendableButtonUrl(b.url ?? '') || !analyserChampsUrl(b.url ?? '').ok);
  const headerReady =
    headerType === 'none' ||
    (headerType === 'TEXT' && headerText.trim() !== '') ||
    ((headerType === 'IMAGE' || headerType === 'VIDEO' || headerType === 'DOCUMENT') && headerHandle !== '');
  /**
   * 🔴 CE QUI MANQUE POUR VALIDER, NOMMÉ. Le bouton se grisait sur CINQ conditions sans en exposer aucune :
   * Julien a saisi `htpps://` au lieu de `https://` et n'a eu qu'un bouton inerte. La raison EXISTAIT
   * pourtant, mais elle vivait dans un attribut `title`, c'est-à-dire une infobulle qu'il faut survoler à la
   * souris et qui n'existe pas au doigt.
   *
   * ⚠️ On ne débloque PAS le bouton : il reste grisé tant qu'il manque quelque chose. C'est la RAISON qui
   * devient visible. Et les cinq conditions sont traitées, pas seulement l'URL : les quatre autres étaient
   * des culs-de-sac identiques.
   */
  const manques: string[] = [
    ...(name.trim() === '' && !pourUnBloc ? [t('le nom du template', 'the template name')] : []),
    ...(body.trim() === '' ? [t('le corps du message', 'the message body')] : []),
    // Meta refuse un corps plus long, mais seulement après l'aller-retour de sa revue : on le dit avant l'envoi.
    ...(caracteresRestants(body, LIMITES_TEMPLATE.corps) < 0
      ? [t(`un corps de ${enClair(LIMITES_TEMPLATE.corps)} caractères au plus (il en fait ${body.length})`, `a body of ${LIMITES_TEMPLATE.corps.toLocaleString(balise('en'))} characters at most (it has ${body.length})`)]
      : []),
    ...(headerUploading ? [t('l’en-tête est encore en cours d’envoi', 'the header is still uploading')] : []),
    ...(!headerReady && !headerUploading
      ? [headerType === 'TEXT'
          ? t('le texte de l’en-tête', 'the header text')
          : t('le média de l’en-tête', 'the header media')]
      : []),
    // Chaque bouton fautif est DÉSIGNÉ par son rang : « un bouton est incomplet » sur un formulaire qui en
    // porte trois laisse chercher lequel.
    // ⚠️ On ACCUMULE, on ne sort pas au premier manque : un bouton FLOW neuf n'a ni libellé ni formulaire,
    // et n'annoncer que le libellé faisait réapparaître le blocage une fois celui-ci saisi. Deux allers
    // pour une seule cause apparente, c'est le cul-de-sac qu'on est en train de fermer.
    ...buttons.flatMap((b, i) => {
      const rang = i + 1;
      const fautes: string[] = [];
      if (b.text.trim() === '') fautes.push(t(`le libellé du bouton ${rang}`, `the label of button ${rang}`));
      if (b.type === 'URL' && !isSendableButtonUrl(b.url ?? '')) {
        fautes.push(t(
          `l’adresse du bouton ${rang} (elle doit commencer par https://)`,
          `the address of button ${rang} (it must start with https://)`,
        ));
      }
      // 🔴 Un champ dans le nom du site ferait de notre domaine un redirecteur ouvert : refusé avant l'envoi, et le
      // serveur le refuse aussi (la même règle, partagée : `web/lib/partage/champs-url.ts`).
      const refusChamps = b.type === 'URL' ? refusChampsUrl(analyserChampsUrl(b.url ?? ''), rang) : null;
      if (refusChamps) fautes.push(refusChamps);
      if (b.type === 'FLOW' && (b.flowId ?? '') === '') fautes.push(t(`le formulaire du bouton ${rang}`, `the form of button ${rang}`));
      return fautes;
    }),
  ];
  const canSubmit = manques.length === 0 && !busy;

  return (
    <div className={isEdit ? '' : 'rounded-carte border border-ink-200 bg-white p-6'}>
      {/* Duplication HONNÊTE : on dit ce qui n'a pas pu être recopié, au lieu de laisser croire à une copie
          conforme. Meta ne rend pas le fichier d'origine d'un visuel, seulement une URL de validation qu'il
          refuse de retélécharger à l'envoi : le visuel doit donc être redéposé à la main. */}
      {duplique && initial && (
        <div className="mb-4 rounded-controle border border-alerte-300 bg-alerte-50 px-3 py-2 text-sm text-alerte-800" data-testid="template-duplication-bandeau">
          <p>
            {t('Copie de « ', 'Copy of "')}{initial.name}{t(' ». Rien n’est envoyé à Meta tant que vous n’avez pas cliqué sur « Créer le template ».', '". Nothing is sent to Meta until you click "Create template".')}
          </p>
          {(initial.headerFormat === 'IMAGE' || initial.headerFormat === 'VIDEO' || initial.headerFormat === 'DOCUMENT') && (
            <p className="mt-1 font-medium">
              {t('Le visuel d’en-tête n’a pas pu être recopié : Meta ne rend pas le fichier d’origine. Redéposez-le ci-dessous.', 'The header media could not be copied: Meta does not return the original file. Upload it again below.')}
            </p>
          )}
          {initial.boutonsNonRelus && (
            <p className="mt-1 font-medium" data-testid="template-duplication-boutons">
              {t('Un bouton téléphone, code à copier, appel ou catalogue n’a pas pu être recopié tel quel : il apparaît ci-dessous comme une réponse rapide. Vérifiez les boutons avant de créer le template.', 'A phone, copy code, call or catalog button could not be copied as is: it appears below as a quick reply. Check the buttons before creating the template.')}
            </p>
          )}
        </div>
      )}
      {!isEdit && !pourUnBloc && (
        <>
          <h2 className="text-base font-semibold text-ink-900">{t('Nouveau template', 'New template')}</h2>
          <p className="mt-1 text-xs text-ink-500">{t('Soumis à Meta pour validation (quelques minutes à quelques heures).', 'Submitted to Meta for review (a few minutes to a few hours).')}</p>
        </>
      )}
      {pourUnBloc && (
        <div className="rounded-controle border border-ink-200 bg-ink-50 px-3 py-2 text-xs text-ink-700" data-testid="template-bloc-bandeau">
          <p>
            {initial
              ? t(`Partant de « ${initial.name} », vous écrivez un NOUVEAU template, soumis à Meta (quelques minutes à quelques heures). L’ancien reste dans Contenu > Templates et continue de partir tant que la nouvelle version du scénario n’est pas en ligne.`, `Starting from "${initial.name}", you write a NEW template, submitted to Meta (a few minutes to a few hours). The old one stays in Content > Templates and keeps going out until the new version of the scenario is live.`)
              : t('Un nouveau template, soumis à Meta (quelques minutes à quelques heures). Son nom se crée tout seul, à partir de celui du scénario.', 'A new template, submitted to Meta (a few minutes to a few hours). Its name is created automatically from the scenario name.')}
          </p>
          <p className="mt-1">
            {t('Publiez ensuite le scénario : s’il est encore en validation, la mise en ligne se fera à l’approbation, et un e-mail vous le dira. Un carousel ou un en-tête image, vidéo ou document se crée dans Contenu > Templates.', 'Then publish the scenario: if it is still under review, it goes live on approval, and an e-mail will tell you. A carousel or an image, video or document header is created in Content > Templates.')}
          </p>
        </div>
      )}

      <div className={`mt-4 grid gap-6 ${colonneEtroite ? '' : 'lg:grid-cols-[minmax(0,1fr)_300px]'}`}>
        {/* Colonne formulaire */}
        <div>
          {!pourUnBloc && (
            <Field label={isEdit ? t('Nom (non modifiable)', 'Name (not editable)') : t('Nom (minuscules, sans espaces)', 'Name (lowercase, no spaces)')}>
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={isEdit} data-testid="template-nom" className={`${inputCls} disabled:bg-ink-50 disabled:text-ink-400`} placeholder="promo_ete" />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Catégorie', 'Category')}>
              <select value={category} onChange={(e) => changerCategorie(e.target.value as CategorieModele)} className={inputCls} data-testid="template-categorie">
                <option value="MARKETING">{categorieTemplate('MARKETING', locale)}</option>
                <option value="UTILITY">{categorieTemplate('UTILITY', locale)}</option>
              </select>
              {pourUnBloc && (
                <p className="mt-1 text-xs text-ink-500">
                  {t('Meta peut reclasser la catégorie. Un template marketing ne part, depuis une automation, qu’aux contacts qui ont donné leur accord.', 'Meta may reclassify the category. A marketing template only goes out, from an automation, to contacts who gave their consent.')}
                </p>
              )}
            </Field>
            <Field label={isEdit ? t('Langue (non modifiable)', 'Language (not editable)') : t('Langue', 'Language')}>
              <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={isEdit} className={`${inputCls} disabled:bg-ink-50 disabled:text-ink-400`}>
                {/* Filet : un template déjà créé avec une langue hors liste (ancien champ libre) garde sa valeur affichée. */}
                {language !== '' && !META_TEMPLATE_LANGUAGES.some((l) => l.code === language) && (
                  <option value={language}>{language}</option>
                )}
                {META_TEMPLATE_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>{l.label} ({l.code})</option>
                ))}
              </select>
            </Field>
          </div>

          {categorieTtl !== null && (
            <Field label={t('Durée de validité', 'Validity period')}>
              <select value={ttl} onChange={(e) => setTtl(Number(e.target.value))} data-testid="template-duree" className={inputCls}>
                {/* Filet : une durée réglée hors de l'éditeur reste affichée, au lieu d'être remplacée en silence. */}
                {!DUREES_VALIDITE[categorieTtl].some((d) => d.secondes === ttl) && (
                  <option value={ttl}>{t(libelleDuree(ttl, 'fr'), libelleDuree(ttl, 'en'))}</option>
                )}
                {DUREES_VALIDITE[categorieTtl].map((d) => (
                  <option key={d.secondes} value={d.secondes}>{t(d.libelle[0], d.libelle[1])}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-ink-500">
                {categorieTtl === 'MARKETING'
                  ? t('Passé ce délai, un message que WhatsApp n’a pas pu livrer est abandonné, sans accusé de livraison : une promo ne part pas après la fin de l’offre. Meta ne l’applique qu’aux envois par la Marketing Messages API.', 'After this period, a message WhatsApp could not deliver is dropped, with no delivery receipt: a promotion does not arrive after the offer ends. Meta only applies it to sends through the Marketing Messages API.')
                  : t('Passé ce délai, un message que WhatsApp n’a pas pu livrer est abandonné, sans accusé de livraison : un rappel n’arrive pas après le rendez-vous.', 'After this period, a message WhatsApp could not deliver is dropped, with no delivery receipt: a reminder does not arrive after the appointment.')}
              </p>
            </Field>
          )}

          <div className="mt-3">
            <label className="mb-1 block text-sm font-medium text-ink-900">{t('En-tête (optionnel)', 'Header (optional)')}</label>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={headerType}
                onChange={(e) => { setHeaderType(e.target.value as 'none' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT'); setDocDepuisChamp(''); clearHeaderMedia(); }}
                className={`${inputCls} max-w-[150px]`}
                data-testid="template-entete-type"
              >
                <option value="none">{t('Aucun', 'None')}</option>
                <option value="TEXT">{t('Texte', 'Text')}</option>
                {/* Dans un bloc, ni image, ni vidéo, ni document : ils se créent dans Contenu > Templates (décision 27). */}
                {!pourUnBloc && <option value="IMAGE">Image</option>}
                {!pourUnBloc && <option value="VIDEO">{t('Vidéo', 'Video')}</option>}
                {/* Meta ne laisse pas modifier un modèle à en-tête Document : proposé à la création seulement. */}
                {!isEdit && !pourUnBloc && <option value="DOCUMENT">{t('Document (PDF)', 'Document (PDF)')}</option>}
              </select>
              {headerType === 'TEXT' && (
                <div className="min-w-[12rem] flex-1">
                  <input value={headerText} onChange={(e) => setHeaderText(e.target.value)} maxLength={LIMITES_TEMPLATE.entete} placeholder={t('Titre fixe (60 car. max, sans variable)', 'Fixed title (60 char. max, no variable)')} className={`${inputCls} w-full`} data-testid="template-entete-texte" />
                  <CompteurCaracteres reste={caracteresRestants(headerText, LIMITES_TEMPLATE.entete)} testId="template-entete-reste" />
                </div>
              )}
              {(headerType === 'IMAGE' || headerType === 'VIDEO' || headerType === 'DOCUMENT') && (
                <>
                  <Bouton variante="secondaire" enCours={headerUploading} type="button" onClick={() => headerFileRef.current?.click()} disabled={headerUploading}>
                    {headerUploading ? 'Upload…' : headerHandle ? t('Remplacer', 'Replace') : headerType === 'IMAGE' ? t('Choisir une image', 'Choose an image') : headerType === 'DOCUMENT' ? t('Choisir un PDF d’exemple', 'Choose a sample PDF') : t('Choisir une vidéo (mp4)', 'Choose a video (mp4)')}
                  </Bouton>
                  <Bouton variante="secondaire" type="button" onClick={() => setMediathequeOuverte(true)} disabled={headerUploading} data-testid="template-entete-mediatheque-ouvrir">
                    {t('Choisir dans la médiathèque', 'Pick from the media library')}
                  </Bouton>
                  {headerFileName && <span className="inline-flex max-w-[160px] items-center gap-1 text-xs text-ink-500"><span className="truncate">{headerFileName}</span><Icone nom="valide" taille="petite" className="text-succes-700" /></span>}
                  {headerNonRange && <span className="text-xs text-ink-500" data-testid="template-entete-non-range">{t('Pas rangé dans la médiathèque', 'Not saved to the media library')} : {headerNonRange}</span>}
                  {mediathequeOuverte && (
                    <ChoixMediatheque
                      tenantId={tenantId}
                      accepte={headerType === 'IMAGE' ? 'entete-image' : headerType === 'VIDEO' ? 'entete-video' : 'entete-document'}
                      testIdPrefix="template-entete"
                      onChoisir={(adresse) => { setMediathequeOuverte(false); void onHeaderMediatheque(adresse); }}
                      onClose={() => setMediathequeOuverte(false)}
                    />
                  )}
                  <input ref={headerFileRef} type="file" accept={headerType === 'IMAGE' ? 'image/png,image/jpeg' : headerType === 'DOCUMENT' ? 'application/pdf' : 'video/mp4'} className="hidden" onChange={(e) => onHeaderFile(e.target.files?.[0])} />
                </>
              )}
            </div>
            {headerType === 'DOCUMENT' && (
              <div className="mt-2">
                <label className="mb-1 block text-sm font-medium text-ink-900" htmlFor="template-entete-source">{t('Document envoyé', 'Document sent')}</label>
                <select
                  id="template-entete-source"
                  value={docDepuisChamp}
                  onChange={(e) => setDocDepuisChamp(e.target.value)}
                  className={`${inputCls} w-full`}
                  data-testid="template-entete-source"
                >
                  <option value="">{t('Ce fichier, le même pour tous', 'This file, the same for everyone')}</option>
                  {customFieldsOnly(bodyState.userFields).map((f) => (
                    <option key={f.key} value={f.key}>{t('Le PDF de la fiche du contact', 'The contact record’s PDF')} : {f.label}</option>
                  ))}
                </select>
                {docDepuisChamp !== '' && (
                  <p className="mt-1 text-xs text-ink-500" data-testid="template-entete-source-aide">
                    {t(
                      'Chaque contact reçoit son propre PDF, par exemple son devis : ce champ contient le PDF recopié de HubSpot, ou l’adresse d’un PDF (celle de la médiathèque convient, 5 Mo au plus). Le fichier choisi ci-dessus ne sert qu’à la validation par Meta. Ce modèle ne part que depuis un scénario : ni campagne, ni envoi depuis l’Inbox.',
                      'Each contact gets their own PDF, for example their quote: this field holds the PDF copied from HubSpot, or the address of a PDF (one from the media library works, 5 MB at most). The file chosen above is only used for Meta’s review. This template is only sent from a scenario: not from a campaign or the Inbox.',
                    )}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="mt-3">
            <TemplateBodyField
              state={bodyState}
              {...(pourUnBloc?.donneesEvenement ? { donneesEvenement: pourUnBloc.donneesEvenement } : {})}
              max={LIMITES_TEMPLATE.corps}
              label={t('Corps du message', 'Message body')}
              placeholder={t('Bonjour [Prénom], voici notre offre 🎉', 'Hello [First name], here is our offer 🎉')}
            />
          </div>

          <div className="mt-3">
            <label className="mb-1 block text-sm font-medium text-ink-900">{t('Pied de page (optionnel)', 'Footer (optional)')}</label>
            <input value={footer} onChange={(e) => setFooter(e.target.value)} maxLength={LIMITES_TEMPLATE.pied} placeholder={t('Petit texte en bas (60 car. max, sans variable)', 'Small text at the bottom (60 char. max, no variable)')} className={inputCls} data-testid="template-pied" />
            <CompteurCaracteres reste={caracteresRestants(footer, LIMITES_TEMPLATE.pied)} testId="template-pied-reste" />
          </div>

          <div className="mt-2">
            <TemplateVariableExamples state={bodyState} />
          </div>

          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between">
              <label className="text-sm font-medium text-ink-900">{t('Boutons', 'Buttons')}</label>
              <div className="flex gap-2 text-xs">
                {/* Un bouton FLOW est EXCLUSIF (contrainte Meta) : on masque les autres si un FLOW est là,
                    et « Flow » remplace tous les boutons par un unique bouton FLOW. */}
                {!hasFlow && (
                  <>
                    <button type="button" onClick={() => setButtons([...buttons, { type: 'QUICK_REPLY', text: '' }])} className="inline-flex items-center gap-1 text-brand-600 hover:underline"><Icone nom="ajouter" taille="petite" />{t('Réponse rapide', 'Quick reply')}</button>
                    <button type="button" onClick={() => setButtons([...buttons, { type: 'URL', text: '', url: '' }])} data-testid="template-ajouter-lien" className="inline-flex items-center gap-1 text-brand-600 hover:underline"><Icone nom="ajouter" taille="petite" />{t('Lien', 'Link')}</button>
                    <button type="button" onClick={() => setButtons([{ type: 'FLOW', text: '', flowId: '' }])} className="inline-flex items-center gap-1 text-brand-600 hover:underline" title={t('Un bouton formulaire : créer un formulaire inline ou en choisir un déjà publié', 'A form button: create an inline form or choose an already published one')}><Icone nom="ajouter" taille="petite" />Flow</button>
                  </>
                )}
              </div>
            </div>
            <div className="space-y-2">
              {buttons.map((b, i) => (
                b.type === 'FLOW' ? (
                  // Bouton FLOW = exclusif : sur sa propre ligne, libellé PLEINE LARGEUR (bien visible) + choix du formulaire dessous.
                  <div key={i} className="space-y-1.5 rounded-controle border border-ink-100 bg-ink-50/50 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-ink-500">{t('Bouton du formulaire', 'Form button')}</span>
                      <button type="button" onClick={() => setButtons(buttons.filter((_, j) => j !== i))} className="text-ink-400 hover:text-danger-600" aria-label={t('Retirer', 'Remove')}><Icone nom="fermer" taille="petite" /></button>
                    </div>
                    <input
                      value={b.text}
                      onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                      maxLength={LIMITES_TEMPLATE.bouton}
                      className={`${inputCls} w-full`}
                      placeholder={t('Texte affiché sur le bouton (25 car. max)', 'Text shown on the button (25 char. max)')}
                    />
                    <CompteurCaracteres reste={caracteresRestants(b.text, LIMITES_TEMPLATE.bouton)} testId={`template-bouton-reste-${i}`} />
                    <select
                      value={b.flowId ?? ''}
                      onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, flowId: e.target.value } : x)))}
                      className={`${inputCls} w-full`}
                    >
                      <option value="">{t('Choisir un formulaire…', 'Choose a form…')}</option>
                      {pubFlows.map((f) => (
                        <option key={f.id} value={f.id}>{f.name}</option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div key={i}>
                    <div className="flex items-center gap-1.5">
                      <span className="w-16 shrink-0 text-xs text-ink-500">{b.type === 'URL' ? t('lien', 'link') : t('réponse', 'reply')}</span>
                      <input
                        value={b.text}
                        onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                        maxLength={LIMITES_TEMPLATE.bouton}
                        data-testid={`template-bouton-texte-${i}`}
                        className={`${inputCls} flex-1`}
                        placeholder={t('Texte du bouton (25 car. max)', 'Button text (25 char. max)')}
                      />
                      {b.type === 'URL' && (
                        <div className="relative flex min-w-0 flex-[2] items-center gap-1">
                          <input
                            ref={(el) => { urlRefs.current[i] = el; }}
                            value={b.url ?? ''}
                            onChange={(e) => setButtons(buttons.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
                            data-testid={`template-bouton-url-${i}`}
                            className={`${inputCls} min-w-0 flex-1 ${urlKo(b) ? 'border-danger-500 focus:border-danger-500 focus:ring-danger-100' : ''}`}
                            title={urlKo(b) ? t('Adresse incomplète ou champ mal placé : voir ce qui manque, sous le formulaire', 'Incomplete address or misplaced field: see what is missing, below the form') : undefined}
                            placeholder={t('https://exemple.fr/page', 'https://example.com/page')}
                          />
                          {/* Le même sélecteur que le corps : il insère {cle} au curseur. Nommé pour son bouton, pour ne
                              pas se confondre avec le « Variable » du corps. */}
                          <button
                            type="button"
                            onClick={() => setUrlPicker((o) => (o === i ? null : i))}
                            data-testid={`template-bouton-url-variable-${i}`}
                            aria-label={t(`Insérer un champ du contact dans l’adresse du bouton ${i + 1}`, `Insert a contact field in the address of button ${i + 1}`)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-controle border border-ink-200 bg-white px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50"
                          >
                            <Icone nom="ajouter" taille="petite" />Variable
                          </button>
                          {urlPicker === i && <FieldPicker options={urlFieldOptions} onPick={(o) => insererChampUrl(i, o)} onClose={() => setUrlPicker(null)} />}
                        </div>
                      )}
                      <button type="button" onClick={() => setButtons(buttons.filter((_, j) => j !== i))} className="shrink-0 text-ink-400 hover:text-danger-600" aria-label={t('Retirer', 'Remove')}><Icone nom="fermer" taille="petite" /></button>
                    </div>
                    {/* Sous le libellé, décalé de la largeur de son étiquette, comme l'exemple d'adresse ci-dessous. */}
                    <div className="pl-[4.375rem]">
                      <CompteurCaracteres reste={caracteresRestants(b.text, LIMITES_TEMPLATE.bouton)} testId={`template-bouton-reste-${i}`} />
                    </div>
                    {b.type === 'URL' && exempleUrl(b.url ?? '') !== null && (
                      <p className="mt-1 break-all pl-[4.375rem] text-xs text-ink-500" data-testid={`template-bouton-url-exemple-${i}`}>
                        {t('exemple :', 'example:')} {exempleUrl(b.url ?? '')}
                      </p>
                    )}
                  </div>
                )
              ))}
            </div>

            {/* Bouton FLOW : choisir un formulaire publié OU en créer un inline (publié aussitôt puis attaché). */}
            {hasFlow && (
              <div className="mt-2">
                {!creatingFlow ? (
                  <button type="button" onClick={() => setCreatingFlow(true)} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
                    <Icone nom="ajouter" taille="petite" />{t('Créer un nouveau formulaire', 'Create a new form')}
                  </button>
                ) : (
                  <div className="rounded-carte border border-brand-200 bg-brand-50/40 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-semibold text-ink-900">{t('Nouveau formulaire', 'New form')}</span>
                      <button type="button" onClick={() => setCreatingFlow(false)} className="text-xs text-ink-500 hover:text-ink-900">{t('Annuler', 'Cancel')}</button>
                    </div>
                    <FlowBuilder
                      tenantId={tenantId}
                      autoPublish
                      onCreated={(flow) => {
                        // FlowSummary synthétique (le sélecteur n'utilise que id/name) : screens inconnus ici -> null.
                        setPubFlows((prev) => [{ id: flow.id, name: flow.name, status: 'PUBLISHED', fields: [], screens: null, createdAt: new Date().toISOString() }, ...prev]);
                        setButtons((list) => list.map((x) => (x.type === 'FLOW' ? { ...x, flowId: flow.id } : x)));
                        setCreatingFlow(false);
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {error && <p className="mt-3 rounded-controle bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
          {ok && <p className="mt-3 rounded-controle bg-succes-50 px-3 py-2 text-sm text-succes-800">{ok}</p>}

          <ListeManques manques={manques} testId="template-manques" busy={busy} />
          <Bouton
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="mt-4 w-full"
            data-testid="template-soumettre"
          >
            {busy ? t('Envoi…', 'Sending…') : isEdit ? t('Enregistrer les modifications', 'Save changes') : pourUnBloc ? t('Soumettre à Meta', 'Submit to Meta') : t('Créer le template', 'Create template')}
          </Bouton>
        </div>

        {/* Colonne aperçu (collante quand elle est A COTE ; en dessous, il n'y a rien a suivre du regard). */}
        <div data-testid="apercu-whatsapp" className={colonneEtroite ? '' : 'lg:sticky lg:top-4 lg:h-fit'}>
          <WhatsAppPreview
            body={body}
            examples={bodyState.examples}
            varLabels={bodyState.varLabels}
            buttons={buttons}
            header={
              headerType === 'none'
                ? null
                : headerType === 'TEXT'
                  ? headerText.trim()
                    ? { format: 'TEXT', text: headerText }
                    : null
                  : { format: headerType, ...(headerPreviewUrl ? { mediaUrl: headerPreviewUrl } : {}) }
            }
            footer={footer}
          />
        </div>
      </div>
    </div>
  );
}
