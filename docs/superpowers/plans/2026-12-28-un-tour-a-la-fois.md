# L'agent IA répond à un message à la fois

## Le défaut

Un contact écrit deux messages à quelques secondes d'écart. Le second arrive pendant que l'agent IA prépare sa réponse au premier, et ouvre un
second tour, joué en parallèle : deux réponses qui s'ignorent, et la mention d'IA écrite deux fois. Vu sur un téléphone le 2026-12-28. Mesuré sur
trente jours : une conversation sur vingt-cinq environ.

## Ce que le lot fait

1. **Un seul tour en cours par conversation.** `prendreLeTour` refuse un tour tant qu'un autre est en cours dans la même session (la marque
   `tour_commence_le`, déjà posée et retirée par le tour). Au-delà de 90 secondes, la marque ne retient plus : le tour précédent est mort, et le
   message suivant ne doit pas attendre le balayage des quinze minutes. La borne reste au-dessus de la durée d'un tour (30 s de modèle, 50 s de
   transcription), tenu par un test.
2. **Le message arrivé pendant un tour n'est jamais perdu.** Le tour note, juste avant de lire la conversation, le dernier message du contact. Une
   fois fini et sa marque retirée, il relit ce dernier message : s'il a changé, il demande le tour suivant, qui voit la première réponse. Si le tour
   a clos la session (sortie, échec, plafond, scénario lancé), le message est confié à la remise « personne ne suit », comme s'il arrivait à
   l'instant, avec toutes ses gardes.
3. **Aucun délai.** Une conversation à un message à la fois ne change pas d'une seconde.
4. **Les pannes** (ajouté à la relecture). Un tour qui lève vieillit sa marque et rattrape quand même. Un tour refusé est gardé en filet : si le
   worker est tué pendant l'autre, il joue une à trois minutes plus tard. Un second vocal arrivé pendant la transcription du premier est transcrit
   aussi. Un visiteur du site passé sur WhatsApp pendant le tour reçoit sa réponse sur WhatsApp.

Ce qui ne change pas : le contact reçoit encore deux réponses, mais la seconde a lu la première. Plusieurs messages arrivés pendant le même tour ne
font plus qu'un tour de plus, donc une réponse et un débit de moins.

Écarté : attendre quelques secondes avant chaque réponse, qui ralentirait toutes les conversations pour une sur vingt-cinq. Et différer le job
(`startAfter`) : la file `agent-turn` est réveillée par notification, un job différé n'en émet pas, et son filet de sondage est de 60 secondes.

Aucune migration, aucun réglage.

## Méthode de livraison

En direct, sans agent, puis une relecture indépendante du diff : c'est le chemin de chaque réponse d'un agent IA en production, et le verrou porte
un invariant que le compilateur ne voit pas (un tour refusé doit toujours être rattrapé par celui qui l'a fait refuser). Réversible : aucune donnée
ne change de forme.

**L'essai réel qui clôt le lot** : dans la SANDBOX, deux messages à trois secondes d'écart. Deux réponses au plus, la mention d'IA une seule fois, et
la seconde réponse tient compte de la première.

## Tests

- Tour : un message arrivé pendant le tour redemande un tour au bon numéro ; aucun message, rien ; session close, le message est confié ; un humain a
  pris la main, rien ; une lecture en panne ne fait pas échouer un tour déjà envoyé.
- Base : un second tour refusé pendant le premier, accepté une fois la marque retirée, accepté au-delà de la borne ; le filet, qui ne joue que sur un tour mort ; le dernier message reçu,
  hors réactions, scopé à l'espace.
- Bout à bout, sans modèle réel : deux messages rapprochés, une seule mention d'IA, la seconde réponse lit la première.

## Déploiement

API et workers, `migration=aucune`. L'ancien worker s'arrête avant que le nouveau parte, et finit ses tours en cours : aucune cohabitation.
