/** Depuis quand un visiteur du site n'est plus là, à la minute, à l'heure ou au jour passés. */
export function partiDepuis(vuIlYaS: number, t: (fr: string, en?: string) => string): string {
  const minutes = Math.max(1, Math.floor(vuIlYaS / 60));
  if (minutes < 60) return t(`Parti il y a ${minutes} min`, `Left ${minutes} min ago`);
  const heures = Math.floor(minutes / 60);
  if (heures < 24) return t(`Parti il y a ${heures} h`, `Left ${heures} h ago`);
  const jours = Math.floor(heures / 24);
  return t(`Parti il y a ${jours} j`, `Left ${jours} d ago`);
}
