import { createApp } from './app';
import { config } from './config';
import { startAlertJob } from './jobs/alert.job';

const app = createApp();

app.listen(config.port, () => {
  console.log(`[server] Yard Sale Finder running on port ${config.port} (${config.nodeEnv})`);
  startAlertJob();
});
