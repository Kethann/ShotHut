/**
 * PM2 config for running the camera FTP bridge on a plain VM (without Docker).
 *
 *   npm i -g pm2
 *   cp backend/ftp-bridge/ftp-bridge.env.example .env.ftp   # fill it in
 *   pm2 start backend/ftp-bridge/ecosystem.config.cjs && pm2 save && pm2 startup
 *
 * Logs: pm2 logs ftp-bridge. The bridge resends any photos still waiting in FTP_SPOOL_DIR when it starts,
 * so restarts (deploys, crashes, reboots) never lose photos.
 */
module.exports = {
  apps: [
    {
      name: "ftp-bridge",
      script: "backend/ftp-bridge/ftp-bridge.ts",
      cwd: `${__dirname}/..`,
      interpreter: "node",
      interpreter_args: "--env-file=.env.ftp --experimental-strip-types",
      instances: 1, // one process: it owns the FTP ports and the spool folder
      exec_mode: "fork",
      autorestart: true,
      max_restarts: 50,
      exp_backoff_restart_delay: 1000,
      kill_timeout: 25_000, // lets in-flight photos finish sending on shutdown
      max_memory_restart: "400M",
      time: true,
    },
  ],
};
