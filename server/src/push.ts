// Notifications that arrive while the app is closed, through the browser's own push service.
import { sendNotification } from 'web-push';
import { orElse, type Tables } from './tables.ts';

export interface Push {
  publicKey: string;
  send(userId: string, message: { title: string; body: string; link: string }): Promise<void>;
}

// The browser names the address to send to, so only the push services of real browsers are used.
const SERVICES = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
export function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && SERVICES.test(url.hostname);
  } catch { return false; }
}

type Device = { id: string; endpoint: string; keys: { p256dh: string; auth: string } };
export function createPush(tables: Tables, { publicKey, privateKey, contact }: { publicKey: string; privateKey: string; contact: string }, send: typeof sendNotification = sendNotification): Push {
  return {
    publicKey,
    async send(userId, message) {
      const devices = await orElse(tables.rows<Device>('push_devices', { user_id: userId }, { limit: 10 }), []);
      await Promise.all(devices.map(async (d) => {
        try {
          await send({ endpoint: d.endpoint, keys: d.keys }, JSON.stringify(message), { vapidDetails: { subject: contact, publicKey, privateKey }, TTL: 86_400, timeout: 10_000 });
        } catch (err) {
          // The person turned notifications off, or removed the app.
          const { statusCode } = err as { statusCode?: number };
          if (statusCode === 404 || statusCode === 410) await tables.remove('push_devices', { id: d.id });
          else console.warn(`[push] ${statusCode ?? (err as Error).name}`);
        }
      }));
    },
  };
}
