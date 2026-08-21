import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  estatesalesApiKey: process.env.ESTATESALES_API_KEY || '',

  jwtSecret: process.env.JWT_SECRET || 'dev-jwt-secret-change-in-production',
  encryptionKey: process.env.ENCRYPTION_KEY || '',
  dbPath: process.env.DB_PATH || './yardly.db',
  allowedOrigin: process.env.ALLOWED_ORIGIN || 'http://localhost:4200',

  cache: {
    craigslistTtl: 20 * 60,   // 20 min
    scraperTtl: 30 * 60,       // 30 min
    mergedTtl: 15 * 60,        // 15 min
    geocodeTtl: 24 * 60 * 60,  // 24 hr
    maxKeys: 500,
  },

  nominatim: {
    baseUrl: 'https://nominatim.openstreetmap.org',
    userAgent: 'YardSaleFinder/1.0 (contact@yardsalefinder.app)',
    minIntervalMs: 500,  // reduced from 1100 — enough for Nominatim's 1 req/s policy with headroom
  },

  scraper: {
    axiosTimeoutMs: 30000,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  },

  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:contact@yardsalefinder.app',
  },

  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.RESEND_FROM || 'Yardly <alerts@yardsalefinder.app>',
  },
};
