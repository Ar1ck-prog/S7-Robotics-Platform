import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { loadEnv } from '../config/env';

export type EncryptedSecret = { ciphertext: string; iv: string; tag: string; version: number };

/** AES-256-GCM envelope encryption for provider API keys. */
@Injectable()
export class AiSecretsService {
  private key(): Buffer {
    const raw = loadEnv().AI_SECRETS_ENCRYPTION_KEY;
    if (!raw) throw new ServiceUnavailableException('Не настроен ключ шифрования AI-интеграций');
    const value = raw.trim();
    const key = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (key.length !== 32) throw new ServiceUnavailableException('Ключ шифрования AI-интеграций должен содержать 32 байта');
    return key;
  }

  encrypt(plain: string): EncryptedSecret {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), version: 1 };
  }

  decrypt(secret: EncryptedSecret): string {
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(secret.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(secret.tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException('Не удалось расшифровать ключ AI-интеграции');
    }
  }
}
