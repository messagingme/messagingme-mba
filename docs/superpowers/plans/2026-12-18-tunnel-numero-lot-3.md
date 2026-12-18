# Le tunnel du numéro, lot 3 : la fenêtre de Meta accompagnée : plan

> **Pour qui exécute :** sous-skill requise : superpowers:executing-plans (un implémenteur, une relecture indépendante en
> fin de lot). Les étapes se cochent (`- [ ]`).

**But :** pendant que la fenêtre de Meta est ouverte, le client a sous les yeux, à gauche de l'écran, chacun des écrans
que Meta va lui montrer, dans l'ordre, avec le geste à faire ; le bouton dit où il en est (bleu à faire, orange ouverte,
rouge à reprendre).

**Architecture :** console seule (`web/`), aucune route ni migration. L'état du bouton se dérive de `useConnexionNumero`
(`busy`, `validation`, `error`, `erreurMeta`, `contactPerdu`) par une fonction pure ; le panneau lit une source unique,
`web/lib/partage/mode-operatoire.ts` (un tableau d'écrans par cas), et des captures recadrées sur la boîte de Meta,
servies depuis `web/public/mode-operatoire/`.

**Technique :** Next.js, Tailwind, Vitest, Playwright ; un script de recadrage (Python, PIL) pour les captures.

**Conception :** `docs/superpowers/specs/2026-12-17-tunnel-numero-accompagne-design.md`, § 9, validée par Julien le
2026-12-17 ; « je veux que tu bosses sur le lot 3 » (2026-12-18).

## Méthode de livraison

**En direct, une livraison, une relecture indépendante du diff en fin de lot**, jugée à l'œil sur captures : c'est de
l'interface (le geste de connexion), sans route ni migration, réversible au push suivant. Ni feature-loop (le visuel ne s'y
prête pas) ni workflow.

**Essai réel qui clôt le lot :** Julien, sur un espace de test, sous Windows avec Chrome puis Edge : il ouvre la fenêtre de
Meta, fait défiler le panneau à la molette (la fenêtre reste devant), clique dans la page (elle passe derrière, et la
ligne du panneau le dit), puis va au bout ; le bouton passe orange, puis la page dit « connecté ». Une annulation rend le
bouton rouge, le panneau reste.

## Décisions prises en chemin (à valider par l'essai réel)

- **La mesure « le clic fait passer la fenêtre derrière, la molette non »** (spec § 9.2) n'est pas faite par Claude : la
  fenêtre de Meta est une vraie fenêtre du système, qu'un navigateur piloté ne reproduit pas. Le comportement par défaut
  de Windows 10 et 11 (« faire défiler les fenêtres inactives au survol », activé) est celui que la spec suppose ; l'essai
  réel le vérifie, et s'il le contredit, on revient à Julien.
- **La ligne de crédit** (fenêtre du partenaire) n'a pas de panneau : ses écrans diffèrent de ceux de Meta et ses
  captures ne sont pas faites ; des étapes écrites sans les avoir vues risqueraient d'être fausses. Son bouton prend les
  couleurs. Le panneau viendra avec les captures de Julien.
- **Les captures « anglaises » des fiches** montrent la fenêtre de Meta en français : une capture par écran, la consigne
  et les libellés de Meta traduits (spec § 9.3).
- **Les écrans sans capture** (la connexion Facebook, l'écran du code) : la consigne seule ; le code en direct remplace la
  capture de l'écran du code.

## Contraintes globales

- Aucun cadratin. Vouvoiement. Français et anglais pour chaque texte ; les libellés de Meta dans les deux langues.
- Trois rayons, une famille d'icônes (`tests/web-formes.test.ts`, `tests/web-icones.test.ts`).
- Aucun clic nécessaire tant que la fenêtre est ouverte : tous les écrans dépliés, lisibles à la molette.

### Tâche 1 : le bouton

**Fichiers :** `web/lib/connexion-numero.ts` (`etatDuBouton`), `web/components/Bouton.tsx` (variantes `attente`, `echec`),
`ParcoursNumero.tsx` (les deux boutons), `QuiRegleMeta.tsx` (le bouton de la ligne), leurs tests.

- [ ] Test : `etatDuBouton` rend `a_faire`, `ouverte`, `validation`, `a_reprendre` (erreur, code de Meta, contact perdu).
- [ ] Les boutons prennent la couleur et le libellé de leur état ; « Rouvrir la fenêtre de Meta » en rouge.

### Tâche 2 : le panneau

**Fichiers :** créer `web/lib/partage/mode-operatoire.ts` et son test, `web/components/ModeOperatoire.tsx`,
`web/public/mode-operatoire/*.webp`, `scripts/mode-operatoire/recadrer.py` ; brancher dans `ParcoursNumero.tsx` et
`QuiRegleMeta.tsx` ; e2e dans `web/e2e/connecter-whatsapp.spec.ts`.

- [ ] Test : chaque cas (`fourni`, `apporte`, `coexistence` ; `fourni_application` y mène, la ligne n'en a pas) a ses écrans, chacun un titre et
  une consigne en deux langues ; chaque capture citée existe ; chaque repère tient dans l'image (0 à 100).
- [ ] e2e : le clic sur le bouton ouvre le panneau (fixé à gauche à partir de 1 024 px, sous le bouton en dessous) ; tous
  les écrans dépliés ; le code en direct dans l'écran du code (numéro fourni) ; « Masquer » le ferme, « Revoir les étapes
  de Meta » le rouvre ; il reste après une annulation ; il se ferme à la connexion ; le lien « Écrivez-nous » de son pied.
- [ ] Captures pour Julien, ordinateur et téléphone.

### Tâche 3 : doc, vérification, publication

- [ ] `features.md` (et l'empreinte des fiches qui citent la section), `documentation.md`, le journal, `wip.md`, l'essai
  réel dans `docs/prive/ESSAIS-REELS.md`.
- [ ] Web : `tsc`, lint, vitest, e2e de la connexion ; racine : les tests qui lisent la console. Relecture indépendante.
- [ ] Push, lecture des deux CI.
