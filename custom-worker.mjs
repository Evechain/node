import handler, { DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js";
import { recoverQueuedCodespaces } from "./lib/codespaces-recovery.mjs";

export default {
  fetch: handler.fetch,

  async scheduled(controller, env, ctx) {
    const task = recoverQueuedCodespaces(env, { limit: 5 });
    ctx.waitUntil(task.then(
      result => console.log("[Evechain Codespaces recovery]", JSON.stringify({
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
        ...result
      })),
      error => console.error("[Evechain Codespaces recovery] failed", error)
    ));
  }
};

export { DOQueueHandler, DOShardedTagCache };
