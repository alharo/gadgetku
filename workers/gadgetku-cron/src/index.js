const CRON_TARGETS = {
  '17 * * * *': {
    repo: 'alharo/gadgetku',
    workflow: 'hourly-gadgetin.yml',
    url: 'https://api.github.com/repos/alharo/gadgetku/actions/workflows/hourly-gadgetin.yml/dispatches',
  },
  '23 * * * *': {
    repo: 'alharo/JagatReview',
    workflow: 'hourly-jagatreview.yml',
    url: 'https://api.github.com/repos/alharo/JagatReview/actions/workflows/hourly-jagatreview.yml/dispatches',
  },
  '29 * * * *': {
    repo: 'alharo/kitabaudio',
    workflow: 'hourly-fernandagunsan.yml',
    url: 'https://api.github.com/repos/alharo/kitabaudio/actions/workflows/hourly-fernandagunsan.yml/dispatches',
  },
};

export default {
  async fetch(_request, env) {
    return Response.json({
      ok: true,
      worker: 'gadgetku-cron',
      schedules: Object.fromEntries(
        Object.entries(CRON_TARGETS).map(([cron, t]) => [cron, `${t.repo}/${t.workflow}`])
      ),
      tokenConfigured: Boolean(env.GITHUB_TOKEN),
    });
  },

  async scheduled(controller, env) {
    const scheduledIso = new Date(controller.scheduledTime).toISOString();
    const target = CRON_TARGETS[controller.cron];

    if (!target) {
      console.error(
        JSON.stringify({
          event: 'cron_dispatch_error',
          reason: 'unknown_cron_schedule',
          cron: controller.cron,
          scheduledTime: scheduledIso,
        })
      );
      return;
    }

    if (!env.GITHUB_TOKEN) {
      console.error(
        JSON.stringify({
          event: 'cron_dispatch_error',
          reason: 'missing_github_token',
          repo: target.repo,
          cron: controller.cron,
          scheduledTime: scheduledIso,
        })
      );
      throw new Error('Secret GITHUB_TOKEN belum diatur di Worker gadgetku-cron.');
    }

    const res = await fetch(target.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gadgetku-cron-worker/1.2',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main', inputs: { source: 'cron' } }),
    });

    if (!res.ok) {
      const errSnippet = (await res.text()).slice(0, 300);
      console.error(
        JSON.stringify({
          event: 'cron_dispatch_failed',
          repo: target.repo,
          workflow: target.workflow,
          status: res.status,
          cron: controller.cron,
          scheduledTime: scheduledIso,
          error: errSnippet,
        })
      );
      throw new Error(`GitHub workflow_dispatch (${target.repo}) failed with HTTP ${res.status}`);
    }

    console.log(
      JSON.stringify({
        event: 'cron_dispatch_ok',
        repo: target.repo,
        workflow: target.workflow,
        status: res.status,
        cron: controller.cron,
        scheduledTime: scheduledIso,
      })
    );
  },
};
