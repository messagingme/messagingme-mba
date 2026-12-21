# La fenêtre de Meta restée sans issue, l'appareil à chaque étape, l'aide au code QR (2026-12-21)

**Origine.** L'espace azw1y0 (2026-12-20) a franchi toute la fenêtre de Meta jusqu'au code QR de la coexistence, puis
s'est arrêté. Deux de ses quatre fenêtres n'ont laissé AUCUNE issue au journal : la reprise après le contact perdu sur
ordinateur, puis la fenêtre ouverte sur iPhone. Le compteur de l'e-mail d'aide n'a donc vu qu'une fenêtre sans retour,
et l'e-mail n'est pas parti. L'onglet « Connexions » de `/ops` ne montrait pas l'appareil, que le journal garde pourtant
(`audit_log.agent_utilisateur`).

## Méthode de livraison

**Implémenteur par lot (moi) et une relecture indépendante du diff**, parce que le lot touche un chemin que la production
emprunte (l'envoi de l'e-mail `aide_connexion` et l'alerte Telegram, à chaque fenêtre de Meta ouverte) et le câblage
partagé (`src/index.ts`).
L'essai réel qui clôt le lot est décrit à la fin du plan.

## Tâches

1. **La fenêtre sans issue, écrite à la réouverture.** Quand la page signale `fenetre_ouverte`, le serveur lit la
   dernière étape de FENÊTRE de l'espace sur sept jours (`ETAPES_FENETRE`, sans `page_ouverte`). Si c'est encore une
   `fenetre_ouverte`, la précédente n'a rien rendu : il écrit `numero.fenetre_sans_issue` (détail : l'heure de
   l'ouverture restée sans issue), puis fait la suite d'une fenêtre sans retour (aide au client, alerte retenue).
   Nouvelle dépendance `derniereEtapeFenetre`, lue par `PgAuditStore.derniereParmi`.
2. **L'aide compte aussi les fenêtres annulées et sans issue.** `ACTIONS_AIDE_CONNEXION` = les fenêtres sans retour,
   plus `fenetre_sans_issue` et `fenetre_annulee`. Une fenêtre annulée appelle l'aide (sans alerte). `ACTIONS_SANS_RETOUR`
   ne change pas : il porte l'encadré de la page et ce que dit l'attente de Claude.
3. **L'e-mail d'aide nomme le code QR** : le chemin dans l'application et « Saisir plutôt le code d'accès ».
4. **`/ops`, onglet Connexions** : chaque étape dit son appareil (`appareilDe`, lu sur l'agent utilisateur : iPhone,
   Android, Mac, Windows, Linux, et le navigateur) ; une dernière fenêtre ouverte depuis plus de 30 minutes sans rien
   après se lit « restée sans réponse », déduit à la lecture.

## Interfaces

- `EmbeddedSignupRouteDeps.derniereEtapeFenetre(tenantId): Promise<string | null>`.
- `EtapeParcours.appareil?: string` ; `EtapeParcours.sansReponse?: true`.

## Tests

- `journaliserEtape` : réouverture après une ouverture → `fenetre_sans_issue` puis l'aide ; après une issue → rien.
  Annulée → l'aide, sans alerte. Chacun vérifié dans les deux sens.
- `appareilDe` sur les agents de l'espace azw1y0 (iPhone Safari, Linux Chrome) et les cas courants.
- Libellé au journal de la nouvelle action (test existant de `parcours-connexion`).

## Déploiement

API seule, sans migration (`migration=aucune`). La console part au push : son écran tolère l'API d'avant (les deux
champs sont optionnels).

## Suite le même jour : la fenêtre qui ne s'ouvre pas

L'espace nbgpp1 (Windows, Firefox) a cliqué trois fois en huit secondes : la fenêtre de Meta ne s'est pas ouverte (le
SDK de Facebook refusé, le plus souvent par la protection anti-pistage), et rien ne le disait. Avec le lot ci-dessus, ces
clics auraient écrit deux « sans issue » à tort, donc l'aide et une alerte. La page signale désormais
`fenetre_non_ouverte` et sa cause (`SdkFacebookIndisponible` porte `sdk_bloque` ou `sdk_absent`), et cette étape clôt
la fenêtre (`ETAPES_FENETRE`). Même méthode (le chemin de la route `/etape`), une relecture courte.

## Essai réel qui clôt le lot

Sur un espace de test sans numéro : ouvrir la fenêtre de Meta, la laisser, recharger la page et la rouvrir. Le journal
porte `numero.fenetre_sans_issue`, l'onglet Connexions la montre avec l'appareil, et à la deuxième fenêtre l'e-mail
`aide_connexion` part.
