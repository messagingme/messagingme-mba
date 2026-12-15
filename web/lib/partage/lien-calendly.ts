/**
 * UNE PAGE DE RÉSERVATION CALENDLY : `calendly.com` ou l'un de ses sous-domaines, en https, jamais l'API. Le serveur s'en
 * sert pour marquer le lien d'un bouton (`src/calendly/marque.ts`), l'écran Automation pour signaler le message rapide qui
 * porte le bouton Calendly parmi les blocs d'invitation d'une relance (lot E du pilote).
 */
export function estLienCalendly(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  const hote = u.hostname.toLowerCase();
  return (hote === 'calendly.com' || hote.endsWith('.calendly.com')) && hote !== 'api.calendly.com';
}
