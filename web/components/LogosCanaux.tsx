'use client';

import { Icone } from '@/components/Icone';
import { useT } from '@/lib/i18n';

/**
 * LES LOGOS DES CANAUX ET SERVICES, en SVG inline : aucune image externe, aucune dépendance (2026-09-25).
 *
 * Tracés de WhatsApp, Google Messages, Meta et HubSpot : Simple Icons (CC0), avec la couleur de marque que la même
 * source retient. HubSpot vivait dans `app/accueil/page.tsx` : il est ici pour servir aux deux endroits.
 *
 * ⚠️ LA CHAÎNE WHATSAPP N'A PAS DE TRACÉ PUBLIÉ : son icône est dessinée ici (des ondes de diffusion, en vert
 * WhatsApp). La remplacer par le glyphe officiel le jour où Meta en publie un.
 */

type Props = { className?: string };

const VERT_WHATSAPP = '#25D366';

/** Le contour extérieur de la bulle WhatsApp (bulle et pointe), tiré du tracé Simple Icons. */
const BULLE_WHATSAPP = 'M20.464 3.488A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z';
/** Le glyphe WhatsApp complet (anneau et combiné), Simple Icons. */
export const GLYPHE_WHATSAPP = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z';

/** WhatsApp : la bulle verte, son anneau blanc et le combiné. */
export function LogoWhatsApp({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} role="img" aria-label="WhatsApp" xmlns="http://www.w3.org/2000/svg">
      <path fill={VERT_WHATSAPP} d={BULLE_WHATSAPP} />
      <path fill="#FFFFFF" d={GLYPHE_WHATSAPP} transform="translate(2.4 2.4) scale(0.8)" />
    </svg>
  );
}

/** Le même, tel que l'en-tête du Live Chat le montre : le glyphe vert dans un rond blanc, lisible sur toute couleur (`src/chat-site/panneau.css`). */
export function PastilleWhatsApp({ className }: Props) {
  return (
    <span className={`inline-flex items-center justify-center rounded-full bg-white${className ? ` ${className}` : ''}`}>
      <svg viewBox="0 0 24 24" className="h-2/3 w-2/3" fill={VERT_WHATSAPP} role="img" aria-label="WhatsApp" xmlns="http://www.w3.org/2000/svg">
        <path d={GLYPHE_WHATSAPP} />
      </svg>
    </span>
  );
}

/** Google Messages (le canal RCS) : la bulle de l'application, en bleu. */
export function LogoGoogleMessages({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="#1A73E8" role="img" aria-label="Google Messages" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zM4.911 7.089h11.456a2.197 2.197 0 0 1 2.165 2.19v5.863a2.213 2.213 0 0 1-2.177 2.178H8.04c-1.174 0-2.04-.99-2.04-2.178v-4.639L4.503 7.905c-.31-.42-.05-.816.408-.816zm3.415 2.19c-.347 0-.68.21-.68.544 0 .334.333.544.68.544h7.905c.346 0 .68-.21.68-.544 0-.334-.334-.545-.68-.545zm0 2.177c-.347 0-.68.21-.68.544 0 .334.333.544.68.544h7.905c.346 0 .68-.21.68-.544 0-.334-.334-.544-.68-.544zm-.013 2.19c-.346 0-.68.21-.68.544 0 .334.334.544.68.544h5.728c.347 0 .68-.21.68-.544 0-.334-.333-.545-.68-.545z" />
    </svg>
  );
}

/** Chaîne WhatsApp : un point qui diffuse, sur le disque vert WhatsApp (dessin maison, voir l'en-tête). */
export function LogoChaineWhatsApp({ className }: Props) {
  const t = useT();
  return (
    <svg viewBox="0 0 24 24" className={className} role="img" aria-label={t('Chaîne WhatsApp', 'WhatsApp Channel')} xmlns="http://www.w3.org/2000/svg">
      <circle cx="12" cy="12" r="12" fill={VERT_WHATSAPP} />
      <circle cx="12" cy="12" r="2" fill="#FFFFFF" />
      <path d="M8.8 8.8a4.5 4.5 0 0 0 0 6.4M15.2 8.8a4.5 4.5 0 0 1 0 6.4M6.3 6.3a8.1 8.1 0 0 0 0 11.4M17.7 6.3a8.1 8.1 0 0 1 0 11.4" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Meta (le compte publicitaire), en bleu Meta. */
export function LogoMeta({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="#0467DF" role="img" aria-label="Meta" xmlns="http://www.w3.org/2000/svg">
      <path d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z" />
    </svg>
  );
}

/** HubSpot : le sprocket officiel monochrome, en orange de marque. */
export function LogoHubSpot({ className }: Props) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="#FF7A59" role="img" aria-label="HubSpot" xmlns="http://www.w3.org/2000/svg">
      <path d="M18.164 7.93V5.084a2.198 2.198 0 001.267-1.978v-.067A2.2 2.2 0 0017.238.845h-.067a2.2 2.2 0 00-2.193 2.193v.067a2.196 2.196 0 001.252 1.973l.013.006v2.852a6.22 6.22 0 00-2.969 1.31l.012-.01-7.828-6.095A2.497 2.497 0 104.3 4.656l-.012.006 7.697 5.991a6.176 6.176 0 00-1.038 3.446c0 1.343.425 2.588 1.147 3.607l-.013-.02-2.342 2.343a1.968 1.968 0 00-.58-.095h-.002a2.033 2.033 0 102.033 2.033 1.978 1.978 0 00-.1-.595l.005.014 2.317-2.317a6.247 6.247 0 104.782-11.134l-.036-.005zm-.964 9.378a3.206 3.206 0 113.215-3.207v.002a3.206 3.206 0 01-3.207 3.207z" />
    </svg>
  );
}

/** Le Live Chat n'est pas une marque : la bulle qu'il pose sur la page (2026-12-24). */
export function LogoLiveChat({ className }: Props) {
  return (
    <span className={`inline-flex items-center justify-center rounded-full bg-brand-600 text-white${className ? ` ${className}` : ''}`}>
      <Icone nom="message" taille="nav" />
    </span>
  );
}

/**
 * Shopify : le sac seul, en vert de marque. Son tracé est celui du logo officiel déjà servi par la console
 * (`public/logos/shopify-noir.svg`, ses deux derniers sous-tracés), sans le logo-mot : à 14 px, seul le sac se lit.
 */
export function LogoShopify({ className }: Props) {
  return (
    <svg viewBox="0 0 75 85" className={className} fill="#95BF47" role="img" aria-label="Shopify" xmlns="http://www.w3.org/2000/svg">
      <path d="M50.91 9.93l-2.53.78a17 17 0 00-1.21-3c-1.79-3.42-4.42-5.23-7.59-5.23h-.66c-.22 0-.18-.23-.28-.33A6.67 6.67 0 0033.36 0c-4.09.12-8.17 3.08-11.48 8.33a33.4 33.4 0 00-4.6 11.94l-8.06 2.5c-2.37.75-2.45.82-2.76 3.06C6.22 27.61 0 75.63 0 75.63l51.52 8.92V9.85a2.49 2.49 0 00-.61.08zM39 13.63l-8.69 2.7a20.6 20.6 0 014.39-8.52 8.89 8.89 0 013-2.15 19.54 19.54 0 011.3 7.97zm-5.58-10.8a4.25 4.25 0 012.46.64 12.06 12.06 0 00-3.17 2.46 23.76 23.76 0 00-5.38 11.3l-7.14 2.21C21.6 12.93 27.11 3 33.43 2.83zm-8 37.48c.28 4.38 11.81 5.34 12.46 15.6.51 8.08-4.29 13.61-11.19 14a16.76 16.76 0 01-12.86-4.37l1.76-7.47s4.59 3.47 8.27 3.23A3.24 3.24 0 0027 58v-.18c-.33-5.72-9.72-5.38-10.31-14.82-.5-7.91 4.69-15.92 16.15-16.64 4.41-.28 6.67.85 6.67.85l-2.62 9.8a15 15 0 00-6.38-1.11c-5 .36-5.1 3.56-5.05 4.37zm16.27-27.52a22.23 22.23 0 00-1.24-7.45c3.11.59 4.64 4.1 5.28 6.2zm11.55 71.55L74.61 79s-9.2-62.23-9.26-62.65a.82.82 0 00-.74-.69l-6.33-.12s-3.67-3.56-5-4.91z" />
    </svg>
  );
}
