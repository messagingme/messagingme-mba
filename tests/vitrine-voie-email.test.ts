import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lire, pagesHtml, texte } from './vitrine-lecture';

/**
 * LA VOIE E-MAIL À CHAQUE PORTE (Julien, 2026-10-27 : « la moitié des gens sur terre n'ont pas de compte gmail !! il
 * faut donc pas les perdre »). La page d'autorisation (`web/app/autoriser/page.tsx`) offre Google, la création de
 * l'espace par l'adresse e-mail et le mot de passe d'un compte existant : une phrase de la vitrine qui dit comment on
 * entre (autoriser, continuer, créer son espace ou son compte, s'inscrire, se connecter) en ne nommant que Google
 * renverrait tous les autres. Chaque bloc de texte de chaque page (paragraphe, élément de liste, titre, lien, bouton,
 * résumé, étiquette, description, chaîne des données structurées) et chaque ligne de `llms.txt` qui nomme Google dans
 * ce contexte nomme aussi l'autre porte : l'adresse e-mail, ou le mot de passe.
 */
// Le portugais du Brésil (2026-12-17) : « autorize », « crie sua conta », « cadastre-se », « conta Google » ; l'autre porte
// y est « o seu e-mail », « endereço de e-mail » ou « senha ». L'espagnol (2026-12-30) : « autorice », « cree su cuenta », « cuenta de Google » ; l'autre porte y est
// « dirección de correo », « su correo » ou « contraseña ». L'allemand : « autorisieren », « Google-Konto » ; l'autre porte y est « E-Mail-Adresse » ou « Passwort ». L'italien : « autorizzi », « account Google » ; l'autre porte y est « la sua email » ou « password ».
// L'indonésien : « izinkan », « akun Google » ; l'autre porte y est « email Anda » ou « kata sandi ».
const ENTREE = /autoris|authori[sz]|continu\w* (avec|with) google|cré\w* (votre|mon|son) (espace|compte)|create (your|my|a) (workspace|account)|espace (se crée|naît)|workspace is created|inscri|sign(ing)?[ -]?(up|in)|connect(ez|er)-vous|log[ -]?in|compte google|google account|autoriz|cri\w* (o seu|a sua|seu|sua) (espaço|conta)|cadastr|conta (do )?google|autoric|contin[uú]\w* con google|cre\w* (su|mi|un) (espacio|cuenta)|espacio se crea|reg[ií]strese|inici\w* sesión|cuenta de google|autorisier|weiter mit google|mit google (fort|weiter)|erstell\w* sie (ihr|ihren|ein|einen) (konto|arbeitsbereich)|arbeitsbereich (wird|entsteht)|registrier|meld\w* sie sich|google-konto|contin\w* con google|cre\w* (il suo|il mio|uno|un) (spazio|account)|spazio (si crea|viene creato|nasce)|si registr|account google|izinkan|lanjut\w* dengan google|buat (ruang kerja|akun)|ruang kerja( anda)? dibuat|mendaftar|akun google/i;
const AUTRE_PORTE = /adresse e-mail|e-mail address|email address|mot de passe|password|endereço de e-mail|(o seu|seu) e-mail|senha|dirección de correo|su correo|contraseña|e-mail-adresse|ihrer e-mail|passwort|indirizzo email|(la )?sua email|email anda|alamat email|kata sandi/i;
/** Les Google qui ne sont pas une façon d'entrer : les magasins, la mesure d'audience, les polices, les applications. */
const GOOGLE_HORS_SUJET = /Google (Play|Analytics|Fonts|Sans|Messages|Authenticator|Chrome|Agenda|Calendar|Ads|Tag Manager)/g;

const googleSeul = (bloc: string): boolean => {
  const propre = bloc.replace(GOOGLE_HORS_SUJET, '');
  return /Google/.test(propre) && ENTREE.test(propre) && !AUTRE_PORTE.test(propre);
};

/** Toutes les chaînes d'une valeur JSON, à toute profondeur. */
const chaines = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(chaines) : v && typeof v === 'object' ? Object.values(v).flatMap(chaines) : [];

/** Les blocs de texte d'une page, tels que le visiteur, les robots et les lecteurs d'écran les lisent. */
function blocs(html: string): string[] {
  const elements = [...html.matchAll(/<(p|li|h[1-6]|summary|a|button|label|figcaption|dt|dd|th|td|blockquote|title)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[2]!);
  const metas = [...html.matchAll(/<meta (?:name|property)="(?:description|og:title|og:description|twitter:title|twitter:description)" content="([^"]*)"/g)].map((m) => m[1]!);
  const etiquettes = [...html.matchAll(/\s(?:aria-label|title|alt)="([^"]*)"/g)].map((m) => m[1]!);
  const structurees = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => chaines(JSON.parse(m[1]!)));
  return [...elements, ...metas, ...etiquettes, ...structurees].map(texte);
}

describe('la vitrine offre la voie e-mail partout où elle dit comment entrer', () => {
  it('le détecteur attrape les tournures « Google seul » et laisse passer les autres', () => {
    for (const phrase of [
      'Autorisez avec Google.', 'Une page s’ouvre : continuez avec Google.', 'Créez votre espace avec votre compte Google.',
      'Create your workspace with Google.', 'Inscrivez-vous avec Google.', 'Sign up with Google.', 'Un compte Google suffit.',
      'Continuez avec Google. Un e-mail vous confirme la création.',
      'Izinkan dengan Google.', 'Buat ruang kerja Anda dengan akun Google.', 'Autorizzi con Google.', 'Crei il suo spazio con il suo account Google.', 'Autorisieren Sie mit Google.', 'Erstellen Sie Ihren Arbeitsbereich mit Ihrem Google-Konto.', 'Autorice con Google.', 'Cree su espacio con su cuenta de Google.', 'Autorize com o Google.', 'Crie sua conta com o Google.', 'Uma conta Google basta.',
    ]) expect(googleSeul(phrase), phrase).toBe(true);
    for (const phrase of [
      'Continuez avec Google ou votre adresse e-mail.', 'Connectez-vous avec Google ou votre mot de passe.',
      'Gratuitement, avec votre compte Google ou une adresse e-mail.', 'Téléchargez-la sur Google Play.',
      'Google Analytics compte les visites.', 'Dans Google Chrome, autorisez les notifications.',
      'Continúe con Google o con su dirección de correo.', 'Sebuah halaman terbuka, dengan Google, email Anda, atau kata sandi.', 'Si apre una pagina, con Google, la sua email o una password.', 'Eine Seite öffnet sich, mit Google, Ihrer E-Mail-Adresse oder einem Passwort.', 'Se abre una página, con Google, su correo o una contraseña.',
      'Autorize com o Google ou o seu e-mail.', 'Google, o seu endereço de e-mail ou a sua senha, depois “Authorize”.',
    ]) expect(googleSeul(phrase), phrase).toBe(false);
  });

  it('🔴 aucune page ne dit comment entrer avec Google seul', () => {
    const fautifs = pagesHtml().flatMap((p) => blocs(lire(p)).filter(googleSeul).map((b) => `${p} : ${b.trim().slice(0, 140)}`));
    expect(fautifs).toEqual([]);
  });

  it('🔴 llms.txt non plus', () => {
    expect(lire('llms.txt').split('\n').filter(googleSeul)).toEqual([]);
  });

  /**
   * « Aucun compte à créer » est vrai avec Google, faux avec l'adresse e-mail (le lien, le nom de l'espace, le mot de
   * passe) : la promesse dit « à l'avance », vraie pour les deux portes (Julien, 2026-11-09). Vitrine, `llms.txt` et
   * README du plugin, publié sur GitHub.
   */
  it('la promesse « aucun compte à créer » dit « à l’avance », partout', () => {
    const promesse = (t: string): boolean => /aucun compte à créer(?! à l['’]avance)|no account to create(?! beforehand)/i.test(t);
    const readme = readFileSync(join(process.cwd(), 'plugin', 'README.md'), 'utf8');
    expect([
      ...pagesHtml().flatMap((p) => blocs(lire(p)).filter(promesse).map((b) => `${p} : ${b.trim().slice(0, 100)}`)),
      ...lire('llms.txt').split('\n').filter(promesse),
      ...readme.split('\n').filter(promesse),
    ]).toEqual([]);
  });
});
