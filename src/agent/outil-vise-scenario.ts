/**
 * UN OUTIL D'AGENT QUI VISE UN SCÉNARIO, en SQL : sa cible le désigne (envoyer un de ses blocs, le lancer), ou une étape
 * de son enchaînement. `t` : l'alias de `agent_tools` ; `param` : le paramètre TEXTE qui porte l'identifiant du scénario.
 *
 * 🔴 Une seule écriture du prédicat : la chute de l'autonomie d'un scénario réécrit par Claude (`retirerAutonomieVisant`,
 * relecture de la 7g-3) et ce que coupe sa suppression (`PgWorkflowStore.attaches`, B10, livraison 7g-6) visent les MÊMES
 * outils. Deux copies dériveraient au premier handler qui viserait un scénario autrement. Sans import : le dépôt des
 * scénarios et celui des outils le lisent l'un comme l'autre.
 *
 * 🔴 Comparé SANS LA CASSE, des deux côtés (relecture de la 7g-6) : la cible d'un outil est écrite telle que saisie, et
 * `z.string().uuid()` accepte un identifiant en majuscules, que l'outil lance très bien (Postgres lit un uuid sans casse).
 * Comparé en texte brut, un tel outil échappait à la page de la suppression et gardait son autonomie. Aucun index ne porte
 * sur `binding` : le plan reste le même balayage des outils de l'espace.
 */
export const outilViseLeScenario = (t: string, param: string): string =>
  `(lower(${t}.binding->>'workflowId') = lower(${param}::text)
    or exists (select 1 from jsonb_array_elements(
                 case when jsonb_typeof(${t}.binding->'etapes') = 'array' then ${t}.binding->'etapes' else '[]'::jsonb end) e
                where lower(e->>'workflowId') = lower(${param}::text)))`;
