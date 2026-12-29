interface SqlCursorLike {
  toArray(): Array<Record<string, unknown>>;
}

interface SqlStorageLike {
  exec(query: string, ...bindings: unknown[]): SqlCursorLike;
}

interface DurableObjectStateLike {
  storage: {
    sql: SqlStorageLike;
  };
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): {
    fetch(request: Request): Promise<Response>;
  };
}

interface Env {
  QUOTA_COUNTER: DurableObjectNamespaceLike;
}

interface QuotaConfig {
  dailyImageLimit: number;
  monthlyGlobalImageLimit: number;
  dailyTextLimit: number;
}

interface ConsumeRequestBody {
  uid: string;
  kind: 'image' | 'text';
  config: QuotaConfig;
  requestWelcomeBonus?: boolean;
  day: string;
  month: string;
}

interface StatusRequestBody {
  uid: string;
  config: QuotaConfig;
  day: string;
  month: string;
}

/**
 * Single-threaded SQLite-backed Durable Object that performs quota checks and
 * increments synchronously, eliminating KV get/put TOCTOU race conditions.
 */
export class QuotaCounter {
  private readonly sql: SqlStorageLike;

  constructor(state: DurableObjectStateLike) {
    this.sql = state.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS counters (
        key TEXT PRIMARY KEY,
        value INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS flags (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
  }

  private getCount(key: string): number {
    const rows = this.sql.exec('SELECT value FROM counters WHERE key = ?', key).toArray();
    const raw = rows[0]?.value;
    return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0;
  }

  private setCount(key: string, value: number, nowMs: number): void {
    this.sql.exec(
      `INSERT INTO counters (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      nowMs,
    );
  }

  private getFlag(key: string): string | null {
    const rows = this.sql.exec('SELECT value FROM flags WHERE key = ?', key).toArray();
    return typeof rows[0]?.value === 'string' ? rows[0].value : null;
  }

  private setFlag(key: string, value: string, nowMs: number): void {
    this.sql.exec(
      `INSERT INTO flags (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      nowMs,
    );
  }

  private buildStatus(uid: string, config: QuotaConfig, day: string, month: string) {
    const dailyImagesUsed = this.getCount(`user:${uid}:img:${day}`);
    const monthlyGlobalImagesUsed = this.getCount(`global:img:${month}`);
    const dailyTextUsed = this.getCount(`user:${uid}:txt:${day}`);
    const welcomeUsed = this.getFlag(`user:${uid}:welcome_cutout_used`) === '1';

    return {
      dailyImagesUsed,
      dailyImagesLimit: config.dailyImageLimit,
      dailyImagesRemaining: Math.max(0, config.dailyImageLimit - dailyImagesUsed),
      monthlyGlobalImagesUsed,
      monthlyGlobalImagesLimit: config.monthlyGlobalImageLimit,
      globalCapReached: monthlyGlobalImagesUsed >= config.monthlyGlobalImageLimit,
      dailyTextUsed,
      dailyTextLimit: config.dailyTextLimit,
      welcomeCutoutAvailable: !welcomeUsed,
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const nowMs = Date.now();

    if (request.method === 'POST' && url.pathname === '/status') {
      const body = (await request.json()) as StatusRequestBody;
      const usage = this.buildStatus(body.uid, body.config, body.day, body.month);
      return Response.json({ usage });
    }

    if (request.method === 'POST' && url.pathname === '/consume') {
      const body = (await request.json()) as ConsumeRequestBody;
      const { uid, kind, config, requestWelcomeBonus, day, month } = body;
      const status = this.buildStatus(uid, config, day, month);

      if (kind === 'image') {
        if (status.globalCapReached) {
          return Response.json(
            {
              error:
                'Monthly demo limit reached for AI image generation. Please try again next month.',
              code: 'GLOBAL_LIMIT_REACHED',
              usage: status,
            },
            { status: 429 },
          );
        }

        if (requestWelcomeBonus && status.welcomeCutoutAvailable) {
          const nextGlobal = status.monthlyGlobalImagesUsed + 1;
          this.setFlag(`user:${uid}:welcome_cutout_used`, '1', nowMs);
          this.setCount(`global:img:${month}`, nextGlobal, nowMs);
          return Response.json({
            usedWelcomeBonus: true,
            usage: {
              ...status,
              monthlyGlobalImagesUsed: nextGlobal,
              globalCapReached: nextGlobal >= config.monthlyGlobalImageLimit,
              welcomeCutoutAvailable: false,
            },
          });
        }

        if (status.dailyImagesUsed >= config.dailyImageLimit) {
          return Response.json(
            {
              error: `Daily limit reached (${config.dailyImageLimit} AI images/day). Try again tomorrow.`,
              code: 'QUOTA_EXCEEDED',
              usage: status,
            },
            { status: 429 },
          );
        }

        const nextDaily = status.dailyImagesUsed + 1;
        const nextGlobal = status.monthlyGlobalImagesUsed + 1;
        this.setCount(`user:${uid}:img:${day}`, nextDaily, nowMs);
        this.setCount(`global:img:${month}`, nextGlobal, nowMs);
        return Response.json({
          usedWelcomeBonus: false,
          usage: {
            ...status,
            dailyImagesUsed: nextDaily,
            dailyImagesRemaining: Math.max(0, config.dailyImageLimit - nextDaily),
            monthlyGlobalImagesUsed: nextGlobal,
            globalCapReached: nextGlobal >= config.monthlyGlobalImageLimit,
          },
        });
      }

      if (status.dailyTextUsed >= config.dailyTextLimit) {
        return Response.json(
          {
            error: `Daily limit reached (${config.dailyTextLimit} AI text requests/day). Try again tomorrow.`,
            code: 'TEXT_QUOTA_EXCEEDED',
            usage: status,
          },
          { status: 429 },
        );
      }

      const nextText = status.dailyTextUsed + 1;
      this.setCount(`user:${uid}:txt:${day}`, nextText, nowMs);
      return Response.json({
        usedWelcomeBonus: false,
        usage: {
          ...status,
          dailyTextUsed: nextText,
        },
      });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const id = env.QUOTA_COUNTER.idFromName('global');
    const stub = env.QUOTA_COUNTER.get(id);
    return stub.fetch(request);
  },
};
