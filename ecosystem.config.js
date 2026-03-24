// PM2 Ecosystem — The Midnight Archive v4
// Deploy: pm2 start ecosystem.config.js --env production

module.exports = {
  apps: [
    {
      name:    'midnight-backend',
      cwd:     './apps/server',
      script:  'dist/index.js',
      // Mediasoup requiere instancia única (no cluster)
      instances: 1,
      exec_mode: 'fork',
      watch:     false,
      max_memory_restart: '512M',
      env_production: {
        NODE_ENV:              'production',
        PORT:                  3000,
        MEDIASOUP_ANNOUNCED_IP: 'IP_PUBLICA_VPS',   // ← cambiar
        MEDIASOUP_RTC_MIN_PORT: 10000,
        MEDIASOUP_RTC_MAX_PORT: 10100,
      },
      error_file: 'logs/backend-error.log',
      out_file:   'logs/backend-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
    {
      name:    'midnight-web',
      cwd:     './apps/web',
      script:  'node_modules/.bin/next',
      args:    'start -p 3001',
      // Next.js sí puede correr en cluster
      instances: 'max',
      exec_mode: 'cluster',
      watch:     false,
      max_memory_restart: '512M',
      env_production: {
        NODE_ENV: 'production',
        PORT:     3001,
      },
      error_file: 'logs/web-error.log',
      out_file:   'logs/web-out.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
};
