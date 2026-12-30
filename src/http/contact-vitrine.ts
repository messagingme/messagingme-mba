import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { RateLimiter } from '../auth/rate-limit';
import { texteDe } from '../lib/erreur';
import { LANGUES, type Langue } from '../../web/lib/partage/langues';

/**
 * Le formulaire de contact de la vitrine (app.messagingme.fr, HTML statique, `site/contact/`). Même chemin
 * que le formulaire de support de la console : un e-mail envoyé par Resend à `SUPPORT_TO`.
 *
 * 🔴 UN FORMULAIRE HTML NATIF, PAS UN `fetch`. La page le poste en `application/x-www-form-urlencoded` et la route
 * répond par une redirection 303 vers la vitrine : aucune requête CORS (une navigation n'en déclenche pas), donc
 * aucune origine à ajouter à `CORS_ORIGINS`, et le formulaire marche sans JavaScript.
 */
export interface ContactVitrineDeps {
  /** false si l'envoi n'est pas configuré (clé Resend ou destinataire manquant) : même condition que le support. */
  enabled: boolean;
  /** Envoie le courriel. Lève sur erreur Resend : la route renvoie alors la personne sur la page, avec l'erreur. */
  envoyer(courriel: { sujet: string; texte: string; repondreA: string }): Promise<void>;
}

/**
 * La seule destination des redirections, écrite ici et jamais lue dans la requête : une adresse de retour prise
 * dans le formulaire ferait de cette route une redirection ouverte.
 */
export const VITRINE = 'https://app.messagingme.fr';

/**
 * Les pages où renvoyer, par langue de la page qui a posté. Le champ caché `langue` ne CHOISIT qu'entre ces chemins écrits
 * ici : il n'en compose aucun. Toute autre valeur, ou son absence, renvoie en français.
 *
 * 🔴 Une langue est connue ICI AVANT que le site ne l'ouvre : l'API se déploie à la main, le site à chaque push, et un
 * formulaire publié avant elle renverrait son visiteur sur la page française. Ses adresses sont donc fixées d'avance, et la
 * page générée les prend telles quelles (`tests/vitrine-langues.test.ts` exige qu'elles existent pour chaque langue ouverte).
 */
export const PAGES = {
  fr: { formulaire: '/contact/', merci: '/contact/merci/' },
  en: { formulaire: '/en/contact/', merci: '/en/contact/thanks/' },
  pt: { formulaire: '/pt/contato/', merci: '/pt/contato/obrigado/' },
  es: { formulaire: '/es/contacto/', merci: '/es/contacto/gracias/' },
  de: { formulaire: '/de/kontakt/', merci: '/de/kontakt/danke/' },
  it: { formulaire: '/it/contatti/', merci: '/it/contatti/grazie/' },
  tr: { formulaire: '/tr/iletisim/', merci: '/tr/iletisim/tesekkurler/' },
  id: { formulaire: '/id/kontak/', merci: '/id/kontak/terima-kasih/' },
  ar: { formulaire: '/ar/contact/', merci: '/ar/contact/thanks/' },
} as const satisfies Record<Langue, { formulaire: string; merci: string }>;
export type { Langue };

/** Lu à part de la demande : un formulaire refusé doit revenir sur la page de sa langue, avec son erreur. */
const LangueDuFormulaire = z.object({ langue: z.enum(LANGUES) });
export const langueDe = (corps: unknown): Langue => {
  const lu = LangueDuFormulaire.safeParse(corps);
  return lu.success ? lu.data.langue : 'fr';
};

const NOMS: Readonly<Record<Exclude<Langue, 'fr'>, string>> = {
  en: 'anglais (page anglaise de la vitrine)',
  pt: 'portugais du Brésil (page portugaise de la vitrine)',
  es: 'espagnol (page espagnole de la vitrine)',
  de: 'allemand (page allemande de la vitrine)',
  it: 'italien (page italienne de la vitrine)',
  tr: 'turc (page turque de la vitrine)',
  id: 'indonésien (page indonésienne de la vitrine)',
  ar: 'arabe (page arabe de la vitrine)',
};
/** La ligne du courriel qui dit la langue du visiteur, pour lui répondre dans la sienne ; rien pour le français. */
export const ligneDeLangue = (langue: Langue): string[] => (langue === 'fr' ? [] : [`Langue : ${NOMS[langue]}`]);

/** Un champ d'une ligne : les retours à la ligne et les blancs répétés deviennent une espace (il finit dans un sujet). */
export const uneLigne = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * Monte des routes qui lisent un formulaire HTML natif. Le lecteur n'existe que dans cette portée : ailleurs, un corps
 * urlencoded reste refusé (415). Partagé par les formulaires de la vitrine (contact, livre blanc), à plat, et par le
 * webhook entrant, qui y passe son lecteur à crochets (`lireFormulaire`). La borne de 64 000 octets vaut pour une route
 * qui n'en pose pas : celle d'une route (`bodyLimit`) prime sur celle du lecteur, mesuré le 2026-12-04.
 */
export function routesDeFormulaire(
  app: FastifyInstance,
  monter: (portee: FastifyInstance) => void,
  options: { lire?: (corps: string) => unknown } = {},
): void {
  const lire = options.lire ?? ((corps: string): unknown => Object.fromEntries(new URLSearchParams(corps)));
  void app.register(async (portee) => {
    portee.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 64_000 }, (_req, corps, fait) => {
      fait(null, lire(String(corps)));
    });
    monter(portee);
  });
}

const Demande = z.object({
  nom: z.string().transform(uneLigne).pipe(z.string().min(1).max(120)),
  societe: z.string().default('').transform(uneLigne).pipe(z.string().max(160)),
  email: z.string().transform(uneLigne).pipe(z.email().max(254)),
  telephone: z.string().default('').transform(uneLigne).pipe(z.string().max(40)),
  message: z.string().transform((s) => s.trim()).pipe(z.string().min(1).max(5000)),
  /** Le pot de miel : caché à l'écran, seul un robot le remplit. */
  site: z.string().default(''),
});
export type DemandeContact = z.infer<typeof Demande>;

/** Le courriel reçu par l'équipe. L'adresse est celle que le visiteur a TAPÉE : rien ne prouve qu'elle est à lui. */
export function courrielDeContact(d: DemandeContact, langue: Langue = 'fr'): { sujet: string; texte: string; repondreA: string } {
  return {
    sujet: `[Vitrine Messaging Me] ${d.nom}${d.societe ? `, ${d.societe}` : ''}`,
    texte: [
      'Nouvelle demande de contact (vitrine app.messagingme.fr)',
      '',
      `Nom : ${d.nom}`,
      `Société : ${d.societe || 'non renseignée'}`,
      `E-mail : ${d.email} (saisi par le visiteur, non vérifié)`,
      `Téléphone : ${d.telephone || 'non renseigné'}`,
      // Pour répondre dans sa langue : chaque page traduite dit la sienne.
      ...ligneDeLangue(langue),
      '',
      d.message,
    ].join('\n'),
    repondreA: d.email,
  };
}

export function registerContactVitrine(app: FastifyInstance, deps: ContactVitrineDeps, vitrine: string = VITRINE): void {
  /**
   * UN plafond pour toute la plateforme, et c'est voulu : derrière Cloudflare puis NPM, sans `trustProxy`, `req.ip`
   * est le même pour tout le monde (`src/auth/routes.ts`, `rateKey`). Un robot qui l'épuise bloque les vrais
   * visiteurs dix minutes ; sans lui, il remplirait la boîte de l'équipe et le quota Resend. Le pot de miel et les
   * formulaires invalides n'y comptent pas : ils ne coûtent aucun envoi.
   */
  const plafond = new RateLimiter(10, 10 * 60_000);

  routesDeFormulaire(app, (portee) => {
    portee.post('/vitrine/contact', async (req, reply) => {
      const langue = langueDe(req.body);
      const pages = PAGES[langue];
      const vers = (chemin: string) => reply.redirect(`${vitrine}${chemin}`, 303);
      const erreur = (code: 'champs' | 'trop' | 'envoi') => vers(`${pages.formulaire}?erreur=${code}#formulaire`);

      const lu = Demande.safeParse(req.body);
      if (!lu.success) return erreur('champs');
      // Au robot, la même réponse qu'à un humain : lui dire qu'on l'a repéré lui apprendrait à contourner.
      if (lu.data.site !== '') return vers(pages.merci);
      if (!plafond.take('vitrine')) return erreur('trop');
      if (!deps.enabled) return erreur('envoi');

      try {
        await deps.envoyer(courrielDeContact(lu.data, langue));
        return vers(pages.merci);
      } catch (err) {
        // Journaliser avant de masquer, comme le support : une panne Resend et un bogue ne se lisent pas pareil.
        // eslint-disable-next-line no-console
        console.error(JSON.stringify({ lvl: 'error', msg: 'contact_vitrine_echec', err: texteDe(err) }));
        return erreur('envoi');
      }
    });
  });
}
