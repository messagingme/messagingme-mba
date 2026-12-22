/**
 * LE PAYS DU VISITEUR, déduit de son adresse IP par Vercel (en-tête `x-vercel-ip-country`), pour ouvrir la console dans sa
 * langue quand son navigateur ne parle aucune des nôtres (`LocaleProvider`). Rend un code à deux lettres, jamais l'IP, et ne
 * garde rien. Hors de Vercel, l'en-tête manque : `null`, et la console s'ouvre en anglais.
 */
export const dynamic = 'force-dynamic';

export function GET(req: Request): Response {
  return Response.json({ pays: req.headers.get('x-vercel-ip-country') }, { headers: { 'cache-control': 'no-store' } });
}
