import { errorResponse, jsonResponse, withAuth } from '../lib/http';
import { getUsageStatusForEnv } from '../lib/quota';
import { Env } from '../lib/types';

export const onRequestGet = (context: { request: Request; env: Env }) =>
  withAuth(context, async ({ env, user }) => {
    const usage = await getUsageStatusForEnv(env, user.uid);
    return jsonResponse({ usage });
  });

export const onRequest = () => errorResponse('Method not allowed.', 405, 'METHOD_NOT_ALLOWED');
