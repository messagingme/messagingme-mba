-- 0353 : la charge HTTP de l'API PAR ESPACE (incident 12 du 2026-12-06, decision de Julien du 2026-12-07).
--
-- La veille de charge a sonne sur le pool d'une copie un dimanche, hors deploiement, avec deux POST /mcp de 5 a 6 s :
-- `http_latences` (0205) dit QUELLE route a peine, jamais QUI l'appelait, et l'instantane de l'incident ne pouvait
-- pas dire quel espace faisait la rafale. Cette table le dit : par fenetre de cinq minutes, par copie et par espace
-- AUTHENTIFIE (`req.auth.tenantId`, pose par la garde ; une requete anonyme n'y entre pas), le nombre de requetes,
-- leur duree cumulee, la plus longue et sa route (le MOTIF Fastify, jamais une adresse).
--
-- Table A PART plutot qu'une colonne de `http_latences` : celle-ci promet « ni identifiant » et un nombre de lignes
-- borne par celui des routes ; un espace par ligne y multiplierait la cle par le nombre de clients.
--
-- `espace` est l'identifiant de l'espace, SANS cle etrangere : une mesure au mieux ne doit pas bloquer la suppression
-- d'un espace, et la purge RGPD n'a pas a la nommer (la ligne s'efface d'elle-meme a la retention, sept jours).
--
-- NON BLOQUANTE : l'ecriture est au mieux (reprise au vidage suivant) et la lecture de l'instantane note la cle
-- « illisible » si la table manque. L'ancien code ne la nomme pas : avant ou apres, l'ancien code survit.

create table if not exists http_espaces (
  -- Debut de la fenetre de cinq minutes, en tete de la cle : elle sert la lecture recente, l'ecriture et la purge.
  fenetre timestamptz not null,
  -- La copie qui a servi (`NOM_API`).
  process text not null,
  espace text not null,
  requetes integer not null default 0,
  somme_ms bigint not null default 0,
  max_ms integer not null default 0,
  -- La route de la plus longue requete de la ligne.
  route_max text not null default '',
  primary key (fenetre, process, espace)
);
