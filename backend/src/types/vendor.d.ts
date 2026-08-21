// Stubs for packages not installed locally — will be available on Pi after npm install

declare module 'web-push' {
  interface PushSubscription {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }
  function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  function sendNotification(sub: PushSubscription, payload: string): Promise<unknown>;
  export default { setVapidDetails, sendNotification };
}

declare module 'resend' {
  export class Resend {
    constructor(apiKey: string);
    emails: {
      send(options: {
        from: string;
        to: string;
        subject: string;
        html: string;
      }): Promise<unknown>;
    };
  }
}
