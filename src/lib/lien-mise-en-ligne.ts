/**
 * L'ADRESSE D'UNE PAGE DU OUI, quand elle SORT de la console (l'e-mail du suivi après séance, CSM virtuel, lot 6,
 * livraison 6.3) : comme celle d'une conversation (`lien-conversation.ts`), elle PORTE L'ESPACE (`e`). Le lien d'un e-mail
 * est ouvert par quelqu'un qui peut être connecté à un AUTRE de ses espaces : la page bascule d'abord sur celui du lien
 * (`web/components/EspaceDuLien.tsx`), puis lit la mise en ligne. L'écran d'un outil (`ECRANS.miseEnLigne`) reste relatif
 * et sans `e` : il s'ouvre dans la session qui l'affiche.
 */

/** Le chemin dans la console : `/mise-en-ligne?id=<mise en ligne>&e=<espace>`. */
export function cheminMiseEnLigne(tenantId: string, miseEnLigneId: string): string {
  return `/mise-en-ligne?id=${encodeURIComponent(miseEnLigneId)}&e=${encodeURIComponent(tenantId)}`;
}

/** L'adresse complète, sur la base de la console (`APP_URL`), sans `/` final doublé. */
export function lienMiseEnLigne(base: string, tenantId: string, miseEnLigneId: string): string {
  return `${base.trim().replace(/\/+$/, '')}${cheminMiseEnLigne(tenantId, miseEnLigneId)}`;
}
