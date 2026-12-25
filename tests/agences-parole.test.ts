import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { dire, entreeServie, ficheServie, FICHES_TUES, source, type Parole } from '../src/agences/parole';
import { entreeDeLaFaq, FAQ } from '../src/aide/faq';
import { champDeFiche, lireFicheDuDepot } from '../src/aide/fiches';
import { reglesPourLaConsole } from '../src/aide/regles-whatsapp';
import { creerRepondeur, OUTIL_REPONDRE } from '../src/aide/repondre';
import { ecrireMessage } from '../src/csm/console/pas';
import { besoinPourLaConsole, besoinsDe, consigneDeLaConsole, famillePourLaConsole, FAMILLES_LISIBLES } from '../src/csm/consigne';
import { OUTILS_DE_VENTE } from '../src/mcp/vente';
import { appel, filDe, monter, ouvrir, reponse, tour } from './csm-fixtures';

/** CE QUE LE CLIENT D'UNE AGENCE LIT DE L'AIDE ET DE L'ASSISTANT : jamais notre nom, notre adresse ni nos prix. */
const PAUL: Parole = { nom: 'Agence Paul', console: 'https://paul.neutre.example', notreConsole: 'https://console.messagingme.app' };
const A_NOUS = /Messaging ?Me|messagingme|€/i;
const DOSSIER = join(__dirname, '..', 'docs', 'aide', 'fiches');
const fiches = (sous = ''): Array<{ cle: string; brut: string }> => readdirSync(join(DOSSIER, sous)).filter((n) => n.endsWith('.md'))
  .map((n) => ({ cle: n.replace(/\.md$/, ''), brut: readFileSync(join(DOSSIER, sous, n), 'utf8') }));

describe('dire et source', () => {
  it('chez nous, rien ne change', () => {
    const t = 'Messaging Me, 49 € par mois (https://app.messagingme.fr/aide/)';
    expect(dire(t, null)).toBe(t);
    expect(source(t, null)).toBe(t);
  });

  it('dire : le nom, la console et nos liens passent au nom de l’agence ; un prix qui n’est pas à nous reste', () => {
    expect(dire('Messaging Me ouvre https://console.messagingme.app/inbox, voyez [la page](https://app.messagingme.fr/aide/). Votre produit coûte 45 €.', PAUL))
      .toBe('Agence Paul ouvre https://paul.neutre.example/inbox, voyez la page. Votre produit coûte 45 €.');
    expect(dire('Écrivez à julien@messagingme.fr.', PAUL)).not.toMatch(A_NOUS);
  });

  it('🔴 un nom d’agence qui ressemble à un motif de remplacement s’écrit tel quel', () => {
    expect(dire('Messaging Me', { ...PAUL, nom: 'Paul $& Co' })).toBe('Paul $& Co');
  });

  it('🔴 un texte de 200 000 caractères se lit en un instant : la boucle est celle de tous les espaces', () => {
    const suites = ['a', '[', '(', '(€', ' ', '\n ', '.', 'messagingme.a', '[a](messagingme.', ', sauf avec la ligne de crédit', ', ou la ligne de crédit', 'Avec la ligne de crédit, ', 'MESSAGINGME_', '1. ', 'https://', '€ ', '![', ')'];
    const debut = Date.now();
    for (const [tete, s] of suites.flatMap((x) => [['', x], ['(', x]] as const)) {
      const long = tete + s.repeat(Math.ceil(200_000 / s.length));
      const avant = Date.now();
      dire(long, PAUL);
      source(long, PAUL);
      expect(Date.now() - avant, JSON.stringify([tete, s])).toBeLessThan(2_000);
    }
    expect(Date.now() - debut).toBeLessThan(10_000);
  });

  it('source : la phrase du prix part, ses voisines et la liste restent', () => {
    expect(source('Ouvrez Offre. La formule coûte 49 € par mois,\nou moins à l’an. Puis validez.\n\n- Un (15 € HT par mois) point.\n- 3,50 € par mois.\n- Deux.', PAUL))
      .toBe('Ouvrez Offre. Puis validez.\n\n- Un point.\n\n- Deux.');
  });

  it('source : ce que l’agence tient part, la carte chez Meta reste', () => {
    expect(source('Vous payez Meta avec votre carte, sauf avec la ligne de crédit, qui les prépaie. Pas de numéro ? Nous vous en fournissons un. Prenez un numéro fourni. Posez-la.', PAUL))
      .toBe('Vous payez Meta avec votre carte. Pas de numéro ? Posez-la.');
    expect(source('Des modèles qui partent : un moyen de paiement chez Meta, ou la ligne de crédit et son crédit WhatsApp (`get_setup_state`).', PAUL))
      .toBe('Des modèles qui partent : un moyen de paiement chez Meta (`get_setup_state`).');
    expect(source('Une estimation. Avec la ligne de crédit, c’est ce qu’elle paiera ; sinon, c’est le prix de Meta par message.', PAUL))
      .toBe('Une estimation. C’est le prix de Meta par message.');
  });

  it('une variable d’environnement que nos consignes nomment ne porte pas notre nom', () => {
    expect(dire('par exemple MESSAGINGME_WEBHOOK_SECRET', PAUL)).toBe('par exemple WHATSAPP_WEBHOOK_SECRET');
  });
});

describe('les sources, telles que le client d’une agence les lit', () => {
  it('🔴 aucune fiche servie, dans les deux langues, ne porte notre nom, notre adresse ni un prix', () => {
    for (const { cle, brut } of [...fiches(), ...fiches('en')]) {
      if (!ficheServie(cle, PAUL)) continue;
      const f = lireFicheDuDepot(`${cle}.md`, brut);
      expect(dire(f.titre, PAUL), cle).not.toMatch(A_NOUS);
      expect(source(f.corps, PAUL), cle).not.toMatch(A_NOUS);
      // Une phrase tue ne vide pas la fiche.
      expect(source(f.corps, PAUL).length, cle).toBeGreaterThan(f.corps.length * 0.6);
    }
  });

  it('🔴 chaque fiche de la rubrique « agences » est tue, et chaque fiche tue existe', () => {
    const toutes = fiches();
    for (const f of toutes) if ((champDeFiche(f.brut, 'rubrique') ?? '').includes('agences')) expect(ficheServie(f.cle, PAUL), f.cle).toBe(false);
    for (const cle of FICHES_TUES) expect(toutes.map((f) => f.cle), cle).toContain(cle);
    expect(ficheServie('choisir-mon-offre#2', PAUL)).toBe(false);
    expect(ficheServie('choisir-mon-offre', null)).toBe(true);
  });

  it('🔴 la FAQ des plafonds d’appels n’est pas servie chez un marchand : ces plafonds ne sont pas les siens', () => {
    expect(FAQ.some((x) => x.id === 'limites-d-appels')).toBe(true);
    expect(entreeServie('limites-d-appels', PAUL)).toBe(false);
    expect(entreeServie('limites-d-appels', null)).toBe(true);
  });

  it('🔴 la FAQ servie et les règles de WhatsApp non plus', () => {
    for (const e of FAQ.filter((x) => entreeServie(x.id, PAUL))) expect(source(entreeDeLaFaq(e.id)!, PAUL), e.id).not.toMatch(A_NOUS);
    expect(source(reglesPourLaConsole(), PAUL)).not.toMatch(A_NOUS);
  });

  it('🔴 la consigne du CSM, ses recettes et ses familles non plus ; elle dit qu’une agence tient l’espace', () => {
    const consigne = source(consigneDeLaConsole({ vend: false }), PAUL);
    expect(consigne).not.toMatch(A_NOUS);
    // Ni un outil que le serveur refuse au client d'une agence.
    for (const nom of OUTILS_DE_VENTE) expect(consigne, nom).not.toContain(nom);
    expect(consigne).not.toContain('numero-britannique');
    expect(consigne).toContain('L’espace d’un client d’agence');
    expect(consigneDeLaConsole()).not.toContain('L’espace d’un client d’agence');
    for (const b of besoinsDe()) expect(source(besoinPourLaConsole(b.id, { vend: false })!, PAUL), b.id).not.toMatch(A_NOUS);
    for (const f of FAMILLES_LISIBLES) expect(source(famillePourLaConsole(f), PAUL), f).not.toMatch(A_NOUS);
  });
});

describe('le CSM chez le client d’une agence', () => {
  it('🔴 sa consigne, ses lectures et ses messages portent le nom de l’agence, jamais le nôtre ni nos prix', async () => {
    const m = monter();
    m.deps.paroleDe = async () => PAUL;
    m.reponses.push(
      reponse(null, [appel('lire_faq')]), reponse(null, [appel('lire_faq', { identifiant: 'numero-fourni' })]),
      reponse(null, [appel('lire_fiche', { cle: 'choisir-mon-offre' })]), reponse(null, [appel('lire_besoin', { besoin: besoinsDe()[0]!.id })]),
      reponse('Bienvenue chez Messaging Me.'),
    );
    const qui = await ouvrir(m);
    await ecrireMessage(m.deps, qui, 'Bonjour', null);
    await tour(m, qui);
    const fil = await filDe(m, qui);
    const sorties = fil.flatMap((e) => (e.role === 'outil' ? [{ outil: e.outil, texte: e.resultat ?? '', erreur: e.erreur }] : []));
    expect(sorties.map((s) => [s.outil, s.erreur])).toEqual([['lire_faq', false], ['lire_faq', true], ['lire_fiche', true], ['lire_besoin', false]]);
    for (const s of sorties) expect(s.texte, s.outil).not.toMatch(A_NOUS);
    expect(sorties[0]!.texte).not.toContain('numero-fourni');
    expect(sorties[2]!.texte).not.toContain('recharger-le-credit-ia');
    const lue = JSON.stringify(m.appelsModele[0]!.messages);
    expect(lue).not.toMatch(A_NOUS);
    expect(lue).toContain('L’espace d’un client d’agence');
    expect(m.appelsModele[0]!.outils!.map((o) => o.name).filter((n) => OUTILS_DE_VENTE.has(n))).toEqual([]);
    expect(JSON.stringify(m.appelsModele[0]!.outils)).not.toMatch(A_NOUS);
    expect(fil.at(-1)).toMatchObject({ role: 'csm', texte: 'Bienvenue chez Agence Paul.' });
  });

  it('l’adresse de la console de l’agence s’ouvre comme la nôtre', async () => {
    const m = monter();
    m.deps.paroleDe = async () => ({ ...PAUL, notreConsole: m.deps.appUrl });
    m.reponses.push(reponse(null, [appel('emmener', { vers: `${PAUL.console}/contacts?onglet=tags` })]), reponse('Voilà.'));
    const qui = await ouvrir(m);
    await ecrireMessage(m.deps, qui, 'Montrez-moi', null);
    await tour(m, qui);
    expect(JSON.stringify(await filDe(m, qui))).toContain('Écran ouvert à côté du panneau : /contacts?onglet=tags');
  });

  it('chez nous, il garde notre nom, nos offres et leurs prix', async () => {
    const m = monter();
    m.reponses.push(reponse('Bienvenue chez Messaging Me.'));
    const qui = await ouvrir(m);
    await ecrireMessage(m.deps, qui, 'Bonjour', null);
    await tour(m, qui);
    expect(JSON.stringify(m.appelsModele[0]!.messages)).toContain('49 €');
    expect((await filDe(m, qui)).at(-1)).toMatchObject({ texte: 'Bienvenue chez Messaging Me.' });
  });
});

describe('le bot d’aide chez le client d’une agence', () => {
  const fiche = (cle: string, titre: string, corps: string) =>
    ({ id: cle, cle, titre, corps, ecran: null, termesTrouves: 3, couverture: 0.9, proximiteTitre: 0.9 });
  const question = { question: 'combien ça coûte', role: 'admin', langue: 'fr' as const, ecranCourant: null };

  it('🔴 il ne lit ni nos fiches de vente ni nos prix, et répond au nom de l’agence', async () => {
    const completer = vi.fn(async (_i: { messages: Array<{ content?: unknown }> }) => ({
      texte: null, finish: 'tool_calls', usage: { tokensIn: 0, tokensOut: 0, coutDollars: 0 },
      appelsOutils: [{ id: 'a', nom: OUTIL_REPONDRE, argumentsJson: JSON.stringify({ reponse: 'Messaging Me vous écrit.' }) }],
    }));
    const deps = {
      depot: { chercher: async () => [
        fiche('choisir-mon-offre#1', 'Choisir mon offre', 'La formule Pro, 49 € par mois.'),
        fiche('recevoir-les-e-mails-de-messaging-me', 'Recevoir les e-mails de Messaging Me', 'Messaging Me écrit. Un contact en plus coûte 20 €.'),
      ] },
      recherche: null, completer: completer as never, modele: 'm',
    };
    const r = await creerRepondeur(deps)({ ...question, parole: PAUL });
    expect(r.texte).toBe('Agence Paul vous écrit.');
    expect(r.sources).toEqual([{ cle: 'recevoir-les-e-mails-de-messaging-me', titre: 'Recevoir les e-mails de Agence Paul' }]);
    const envoye = JSON.stringify(completer.mock.calls[0]![0].messages);
    expect(envoye).not.toMatch(A_NOUS);
    expect(envoye).toContain('voir avec son agence');
    await creerRepondeur(deps)({ ...question, parole: null });
    expect(JSON.stringify(completer.mock.calls[1]![0].messages)).toContain('49 €');
  });
});
