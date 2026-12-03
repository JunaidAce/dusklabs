module.exports = {
  apps: [
    {
      name: 'strawlabs-api',
      cwd: __dirname + '/..',
      script: 'apps/api/dist/server.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
