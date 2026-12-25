import type { FetchLike } from './templates';
import { appelGraph } from './graph';

/**
 * Vérification d'un numéro d'un WABA, entièrement par API, sans la popup d'Embedded Signup (un iframe d'un autre
 * domaine, impossible à remplir) : c'est ce qui permet d'automatiser l'OTP.
 *
 * Ordre strict : `requestCode` (Meta appelle le numéro et dicte le code), puis `verifyCode`.
 * L'activation (`/register` + PIN) reste dans `MetaEmbeddedSignupClient.register`, seule source de cet appel.
 *
 * Plafond Meta : 10 requêtes par numéro sur 72 heures, toutes étapes confondues. Aucune méthode n'est donc
 * rejouée automatiquement : un retry grillerait le quota, et un numéro bloqué attend 72 h.
 */
export class MetaPhoneRegisterClient {
  constructor(
    private readonly token: string,
    private readonly version = 'v25.0',
    private readonly fetchImpl: FetchLike = fetch,
    private readonly baseUrl = 'https://graph.facebook.com',
  ) {}

  private async post(path: string, body: Record<string, string>): Promise<void> {
    await appelGraph(this.fetchImpl, this.token, `${this.baseUrl}/${this.version}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  /**
   * `POST /{phone_number_id}/request_code`. VOICE par défaut : Meta déconseille le SMS sur un numéro VoIP, et les
   * numéros du pool sont en voix seule ; le SMS reste offert au client, seul à savoir si son numéro est VoIP.
   * `language` est forcé (« fr ») sans quoi Meta dicte le code dans une autre langue, mal transcrite.
   */
  async requestCode(phoneNumberId: string, opts: { methode?: 'VOICE' | 'SMS'; language?: string } = {}): Promise<void> {
    await this.post(`${encodeURIComponent(phoneNumberId)}/request_code`, {
      code_method: opts.methode ?? 'VOICE',
      language: opts.language ?? 'fr',
    });
  }

  /**
   * `POST /{phone_number_id}/verify_code`, avec le code capté par la transcription. Après lui, le numéro est
   * vérifié mais pas activé : il ne peut rien envoyer tant que `MetaEmbeddedSignupClient.register` n'a pas posé le PIN.
   */
  async verifyCode(phoneNumberId: string, code: string): Promise<void> {
    await this.post(`${encodeURIComponent(phoneNumberId)}/verify_code`, { code });
  }
}
