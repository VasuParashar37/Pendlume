import nodemailer from 'nodemailer';
import webpush from 'web-push';
import type { Device } from '@prisma/client';
import type { FastifyBaseLogger } from 'fastify';
import {
  MockEmailProvider,
  PermanentEmailError,
  type EmailProvider,
} from './email-provider.js';

export function mailer(logger: FastifyBaseLogger): EmailProvider {
  if (process.env.EMAIL_PROVIDER !== 'smtp')
    return new MockEmailProvider(logger);
  if (!process.env.SMTP_URL) throw new Error('SMTP_URL required');
  const transport = nodemailer.createTransport(process.env.SMTP_URL, {
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    async sendEmail(message) {
      const result = await transport.sendMail(message);
      if (!result.accepted.length)
        throw new PermanentEmailError('SMTP rejected recipient');
    },
  };
}
export function webEndpoint(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      [
        'fcm.googleapis.com',
        'updates.push.services.mozilla.com',
        'web.push.apple.com',
        'wns.windows.com',
      ].some(
        (host) => url.hostname === host || url.hostname.endsWith('.' + host),
      )
    );
  } catch {
    return false;
  }
}
export async function pushDevice(device: Device, title: string, body: string) {
  if (device.channel === 'WEB_PUSH') {
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT)
      throw new PermanentEmailError('Configure VAPID credentials');
    if (!webEndpoint(device.endpoint) || !device.auth || !device.p256dh)
      throw new PermanentEmailError('Invalid browser subscription');
    await webpush.sendNotification(
      {
        endpoint: device.endpoint,
        keys: { auth: device.auth, p256dh: device.p256dh },
      },
      JSON.stringify({ title, body: body.slice(0, 500) }),
      {
        timeout: 10000,
        vapidDetails: {
          subject: VAPID_SUBJECT,
          publicKey: VAPID_PUBLIC_KEY,
          privateKey: VAPID_PRIVATE_KEY,
        },
      },
    );
    return;
  }
  const response = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.EXPO_ACCESS_TOKEN
        ? { Authorization: 'Bearer ' + process.env.EXPO_ACCESS_TOKEN }
        : {}),
    },
    body: JSON.stringify({
      to: device.endpoint,
      title,
      body: body.slice(0, 500),
    }),
  });
  if (!response.ok) throw new Error('Expo HTTP ' + response.status);
  const result = (await response.json()) as { data?: { status: string } };
  if (result.data?.status !== 'ok')
    throw new PermanentEmailError('Expo rejected push ticket');
}
