// scripts/vitrine/jumelles-pt.ts
// Les pages du pilote portugais du Brésil (2026-12-16, plan docs/superpowers/plans/2026-12-16-vitrine-portugais.md) :
// chaque page française et sa jumelle portugaise, sous /pt/. Un module à part, que lisent l'outil anglais (pour le bloc
// hreflang de la jumelle anglaise) et l'outil portugais.

export const JUMELLES_PT: Readonly<Record<string, string>> = {
  '/': '/pt/',
  '/tarifs/': '/pt/precos/',
  '/developpeurs/': '/pt/desenvolvedores/',
  '/api-whatsapp-business/': '/pt/api-oficial-whatsapp/',
  '/coexistence-whatsapp/': '/pt/coexistencia-whatsapp/',
  '/chatbot-whatsapp/': '/pt/chatbot-whatsapp/',
  '/mcp-whatsapp/': '/pt/mcp-whatsapp/',
  '/serveur-mcp/': '/pt/servidor-mcp/',
  '/evolution-api-z-api/': '/pt/evolution-api-z-api/',
  '/outils/lien-whatsapp/': '/pt/ferramentas/gerador-de-link-whatsapp/',
  '/outils/qr-code-whatsapp/': '/pt/ferramentas/qr-code-whatsapp/',
};
