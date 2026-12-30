const GITHUB_DISPATCH_URL =
  'https://api.github.com/repos/alharo/gadgetku/actions/workflows/hourly-gadgetin.yml/dispatches';

export default {
  async fetch(_request, env) {
    return Response.json({
      ok: true,
      worker: 'gadgetku-cron',
      schedule: '17 * * * *',
      target: 'alharo/gadgetku/.github/workflows/hourly-gadgetin.yml',
      tokenConfigured: Boolean(env.GITHUB_TOKEN),
    });
  },

  async scheduled(controller, env) {
    const scheduledIso = new Date(controller.scheduledTime).toISOString();

    if (!env.GITHUB_TOKEN) {
      console.error(
        JSON.stringify({
          event: 'cron_dispatch_error',
          reason: 'missing_github_token',
          cron: controller.cron,
          scheduledTime: scheduledIso,
        })
      );
      throw new Error('Secret GITHUB_TOKEN belum diatur di Worker gadgetku-cron.');
    }

    const res = await fetch(GITHUB_DISPATCH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gadgetku-cron-worker/1.0',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main' }),
    });

    if (!res.ok) {
      const errSnippet = (await res.text()).slice(0, 300);
      console.error(
        JSON.stringify({
          event: 'cron_dispatch_failed',
          status: res.status,
          cron: controller.cron,
          scheduledTime: scheduledIso,
          error: errSnippet,
        })
      );
      throw new Error(`GitHub workflow_dispatch failed with HTTP ${res.status}`);
    }

    console.log(
      JSON.stringify({
        event: 'cron_dispatch_ok',
        status: res.status,
        cron: controller.cron,
        scheduledTime: scheduledIso,
      })
    );
  },
};
