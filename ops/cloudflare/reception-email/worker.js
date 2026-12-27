/**
 * LA RÉCEPTION DES RÉPONSES PAR E-MAIL (plan 2026-12-27-email-aller-retour.md). Cloudflare Email Routing remet ici chaque message
 * adressé à `reponse+<jeton>@reponses.<domaine>` ; ce Worker le signe et le poste à notre API, qui décide de tout. Il n'en garde rien.
 *
 * 🔴 UNE RÉPONSE N'EST JAMAIS PERDUE EN SILENCE. Un refus définitif (`setReject`) revient à l'expéditeur par son propre serveur,
 * avec notre phrase. Une panne de notre côté fait ÉCHOUER le Worker : ne jamais avaler l'erreur, le message passerait pour reçu.
 * 🔴 La chaîne signée est celle de `src/email/reception-signature.ts`, au caractère près (`tests/reception-email-worker.test.ts`).
 */

/** Le même plafond que la porte (`TAILLE_EMAIL_MAX`, `src/email/reception-signature.ts`). */
export const TAILLE_MAX = 15 * 1024 * 1024;

/** L'attente avant chaque nouvel essai. */
const ATTENTES_MS = [1000, 3000];

/** Ce que l'expéditeur lit dans l'avis de son serveur. Sans accent : tous les serveurs n'en acceptent pas à cet endroit. */
export const REFUS = {
  inconnue: "This address no longer accepts replies. Votre message n'est pas parti : cette adresse n'existe plus.",
  lourd: 'This message is too large (15 MB maximum). Votre message est trop lourd : 15 Mo au maximum.',
};

const hexa = (octets) => [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');

/** Les en-têtes signés de l'envoi à l'API. Les adresses voyagent encodées : un en-tête HTTP ne porte que de l'ASCII. */
export async function entetesSignes(secret, { destinataire, expediteur, corps, instant }) {
  const a = encodeURIComponent(destinataire);
  const de = encodeURIComponent(expediteur);
  const empreinte = hexa(await crypto.subtle.digest('SHA-256', corps));
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = hexa(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(`${instant}\n${a}\n${de}\n${empreinte}`)));
  // La clé de la porte : l'API la vérifie avant de lire le corps (`verifierPorteEmail`).
  const porte = hexa(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(`porte\n${instant}\n${a}`)));
  return {
    'content-type': 'message/rfc822',
    'x-mm-instant': String(instant),
    'x-mm-porte': porte,
    'x-mm-destinataire': a,
    'x-mm-expediteur': de,
    'x-mm-signature': signature,
  };
}

export default {
  async email(message, env) {
    if (message.rawSize > TAILLE_MAX) {
      message.setReject(REFUS.lourd);
      return;
    }
    const corps = await new Response(message.raw).arrayBuffer();
    let dernier = '';
    for (let essai = 0; essai <= ATTENTES_MS.length; essai += 1) {
      if (essai > 0) await new Promise((suite) => { setTimeout(suite, env.SANS_ATTENTE ? 0 : ATTENTES_MS[essai - 1]); });
      try {
        // Signé à chaque essai : l'instant porte la fraîcheur que l'API vérifie.
        const headers = await entetesSignes(env.EMAIL_ENTRANT_SECRET, {
          destinataire: message.to, expediteur: message.from, corps, instant: Math.floor(Date.now() / 1000),
        });
        const r = await fetch(`${env.API_URL}/webhooks/email-entrant`, { method: 'POST', headers, body: corps });
        if (r.ok) return;
        if (r.status === 410) { message.setReject(REFUS.inconnue); return; }
        if (r.status === 413) { message.setReject(REFUS.lourd); return; }
        dernier = `statut ${r.status}`;
      } catch (err) {
        dernier = err instanceof Error ? err.name : 'erreur';
      }
    }
    // Ni l'adresse ni le jeton dans le journal de Cloudflare.
    throw new Error(`reception-email : notre API n'a pas pris le message (${dernier})`);
  },
};
