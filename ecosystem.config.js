module.exports = {
  apps: [
    {
      name: 'yardly',
      script: 'backend/dist/server.js',
      cwd: '/home/pi/yardly',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
    {
      name: 'cloudflared',
      script: 'cloudflared',
      interpreter: 'none',
      args: 'tunnel --url http://localhost:3000',
      cwd: '/home/pi/yardly',
      autorestart: true,
      restart_delay: 5000,
    },
  ],
};
