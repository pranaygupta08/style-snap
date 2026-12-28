import { errorResponse, jsonResponse, withAuth } from '../lib/http';
import { getQuotaConfig, getUsageStatus } from '../lib/quota';
import { Env } from '../lib/types';

export const onRequestGet = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ env, user }) => {
    const config = getQuotaConfig(env);
    const usage = await getUsageStatus(env.QUOTA_KV, user.uid, config);
    return jsonResponse({ usage });
  });

export const onRequest = () => errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');
