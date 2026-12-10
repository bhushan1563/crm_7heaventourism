// PM2 process file for the separate Flight Check (Python) service:  pm2 start deploy/ecosystem.flight.config.cjs
// Deliberately its own PM2 app, not part of deploy/ecosystem.config.cjs - a push to main (which restarts
// "7heaven-crm") does not touch this one; run deploy/setup-flight-service.sh again to pick up a code change here.
const path = require('path');

const serviceDir = path.resolve(__dirname, '../flight-service');

module.exports = {
  apps: [
    {
      name: 'flight-check-service',
      cwd: serviceDir,
      script: path.join(serviceDir, '.venv/bin/uvicorn'),
      args: 'app.main:app --host 127.0.0.1 --port 8008',
      interpreter: 'none',

      autorestart: true,
      min_uptime: '15s',
      max_restarts: 10,
      restart_delay: 3000,

      time: true
    }
  ]
};
