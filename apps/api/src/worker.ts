import { backup, createApp } from './app';
import type { Env } from './env';

const app = createApp();

export default {
  fetch: (req: Request, env: Env, ctx: unknown) => app.fetch(req, env, ctx as never),
  scheduled: async (_event: unknown, env: Env) => {
    await backup(env);
  },
};
