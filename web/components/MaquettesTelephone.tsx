'use client';

import { Icone } from '@/components/Icone';
import { GLYPHE_WHATSAPP } from '@/components/LogosCanaux';
import { useT } from '@/lib/i18n';
import { IPHONE_WHATSAPP_BUSINESS, LOGO_WHATSAPP_BUSINESS } from '@/lib/questions-numero';

/**
 * LES TÉLÉPHONES DESSINÉS DU TUNNEL DU NUMÉRO (lot 2, Julien, 2026-12-17 : « un écran de téléphone réaliste, genre
 * iPhone »). Des maquettes de ce que le client voit sur son téléphone, d'où leurs `<svg>` (déclarés dans
 * `tests/web-icones.test.ts`). Rien n'y est cliquable.
 */

/** Les icônes neutres de l'écran d'accueil : des couleurs d'applications, sans marque. */
const NEUTRES = ['#f2c14e', '#7aa6e8', '#e8836f', '#9ad1a6', '#b79ae8', '#f0a6c8', '#8fd3e8', '#c9c9cf', '#f5b971', '#a3b8f0', '#e6d98c', '#94a3b8'];

/** Le châssis d'un iPhone (titane, îlot, heure) autour d'un écran de 180 sur 380, dessiné dans un `<svg>` de 200 sur 400. */
function Chassis({ fond, children }: { fond: string; children: React.ReactNode }) {
  return (
    <>
      <rect x="1" y="1" width="198" height="398" rx="36" fill="#9a9a9f" />
      <rect x="4" y="4" width="192" height="392" rx="33" fill="#1c1c1e" />
      <rect x="10" y="10" width="180" height="380" rx="28" fill={fond} />
      {children}
      <rect x="72" y="18" width="56" height="16" rx="8" fill="#000" />
      <text x="34" y="31" fontSize="11" fontWeight="600" fill={fond === '#ffffff' ? '#111' : '#fff'} fontFamily="system-ui, sans-serif">9:41</text>
    </>
  );
}

/**
 * L'iPhone de « Utilisez-vous l'application WhatsApp Business ? » (conception, § 8.4) : une grille d'icônes neutres,
 * WhatsApp barrée d'une croix rouge, WA Business entourée d'un anneau qui pulse (sans animation pour qui la refuse).
 */
export function IphoneWhatsAppBusiness() {
  const t = useT();
  const cellule = (i: number) => ({ x: 19 + (i % 4) * 42, y: 58 + Math.floor(i / 4) * 58 });
  const wa = cellule(4), wab = cellule(6);
  const T = 34;
  return (
    <figure data-testid="iphone-whatsapp-business" className="w-40 shrink-0">
      <svg viewBox="0 0 200 400" role="img" aria-label={t(IPHONE_WHATSAPP_BUSINESS.alt.fr, IPHONE_WHATSAPP_BUSINESS.alt.en)} className="h-auto w-full">
        <defs>
          <linearGradient id="fond-iphone" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3b5bdb" />
            <stop offset="1" stopColor="#9c36b5" />
          </linearGradient>
        </defs>
        <Chassis fond="url(#fond-iphone)">
          {NEUTRES.map((c, i) => {
            const n = [0, 1, 2, 3, 5, 7, 8, 9, 10, 11, 12, 13][i]!;
            const p = cellule(n);
            return <rect key={c} x={p.x} y={p.y} width={T} height={T} rx="8" fill={c} opacity="0.9" />;
          })}
          {/* WhatsApp, l'application ordinaire : barrée. */}
          <rect x={wa.x} y={wa.y} width={T} height={T} rx="8" fill="#25d366" />
          <svg x={wa.x + 6} y={wa.y + 6} width="22" height="22" viewBox="0 0 24 24"><path d={GLYPHE_WHATSAPP} fill="#fff" /></svg>
          <line x1={wa.x - 4} y1={wa.y - 4} x2={wa.x + T + 4} y2={wa.y + T + 4} stroke="#e03131" strokeWidth="4.5" strokeLinecap="round" />
          <line x1={wa.x + T + 4} y1={wa.y - 4} x2={wa.x - 4} y2={wa.y + T + 4} stroke="#e03131" strokeWidth="4.5" strokeLinecap="round" />
          <text x={wa.x + T / 2} y={wa.y + T + 11} fontSize="8" textAnchor="middle" fill="#fff" fontFamily="system-ui, sans-serif">WhatsApp</text>
          {/* WhatsApp Business : entourée, l'anneau pulse. */}
          <circle cx={wab.x + T / 2} cy={wab.y + T / 2} r="25" fill="none" stroke="#ffd43b" strokeWidth="3.5" className="motion-safe:animate-pulse" />
          <image href={LOGO_WHATSAPP_BUSINESS} x={wab.x} y={wab.y} width={T} height={T} />
          <text x={wab.x + T / 2} y={wab.y + T + 11} fontSize="8" textAnchor="middle" fill="#fff" fontWeight="700" fontFamily="system-ui, sans-serif">WA Business</text>
          <rect x="76" y="376" width="48" height="4" rx="2" fill="#fff" opacity="0.8" />
        </Chassis>
      </svg>
      <figcaption className="mt-2 space-y-1 text-xs">
        <span className="flex items-start gap-1.5 text-ink-900">
          <Icone nom="valide" taille="petite" className="mt-0.5 shrink-0 text-succes" />
          {t(IPHONE_WHATSAPP_BUSINESS.oui.fr, IPHONE_WHATSAPP_BUSINESS.oui.en)}
        </span>
        <span className="flex items-start gap-1.5 text-ink-700">
          <Icone nom="refuse" taille="petite" className="mt-0.5 shrink-0 text-danger-600" />
          {t(IPHONE_WHATSAPP_BUSINESS.non.fr, IPHONE_WHATSAPP_BUSINESS.non.en)}
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * Un téléphone ouvert sur la liste des conversations de WhatsApp, vue par un client : la première conversation porte
 * `nom` (le numéro de l'entreprise, ou son nom par l'API), les autres sont floues (conception, § 8.3).
 */
export function ListeConversations({ titre, nom, message, testid }: { titre: string; nom: string; message: string; testid: string }) {
  const t = useT();
  return (
    <figure data-testid={testid} className="w-36 sm:w-44">
      <figcaption className="mb-2 text-center text-sm font-semibold text-ink-900">{titre}</figcaption>
      <svg viewBox="0 0 200 400" role="img" aria-label={`${titre} : ${nom}`} className="h-auto w-full">
        <Chassis fond="#ffffff">
          <text x="24" y="66" fontSize="17" fontWeight="700" fill="#111" fontFamily="system-ui, sans-serif">{t('Discussions', 'Chats')}</text>
          {/* La conversation de l'entreprise, en tête. */}
          <circle cx="34" cy="100" r="13" fill="#dfe6e9" />
          <text x="53" y="97" fontSize="11" fontWeight="700" fill="#111" fontFamily="system-ui, sans-serif">{nom}</text>
          <text x="53" y="111" fontSize="8" fill="#667781" fontFamily="system-ui, sans-serif">{message}</text>
          <text x="184" y="90" fontSize="7" textAnchor="end" fill="#25d366" fontFamily="system-ui, sans-serif">9:40</text>
          <circle cx="178" cy="107" r="5.5" fill="#25d366" />
          <text x="178" y="109.5" fontSize="7" textAnchor="middle" fill="#fff" fontFamily="system-ui, sans-serif">1</text>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i} opacity="0.45">
              <circle cx="34" cy={150 + i * 46} r="13" fill="#dfe6e9" />
              <rect x="53" y={140 + i * 46} width={80 - (i % 3) * 12} height="8" rx="4" fill="#cfd8dc" />
              <rect x="53" y={154 + i * 46} width={104 - (i % 2) * 20} height="6" rx="3" fill="#e5eaec" />
            </g>
          ))}
        </Chassis>
      </svg>
    </figure>
  );
}
