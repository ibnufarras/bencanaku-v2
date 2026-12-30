import { toWib } from '../_lib/response.js';
import { onRequestGet as weather } from './weather.js';
import { onRequestGet as earthquakes } from './earthquakes.js';
import { onRequestGet as flood } from './flood.js';

const CHECKS = { weather, earthquakes, flood };

export async function onRequestGet(context) {
  const entries = await Promise.all(
    Object.entries(CHECKS).map(async ([name, handler]) => {
      try {
        return [name, (await (await handler(context)).json()).status];
      } catch (e) {
        console.error('health', name, e);
        return [name, 'unavailable'];
      }
    }),
  );

  const states = entries.map(([, state]) => state);
  let status = 'degraded';
  if (states.every((s) => s === 'ok')) status = 'ok';
  else if (states.every((s) => s === 'unavailable')) status = 'down';

  return Response.json(
    {
      status,
      checkedAt: toWib(new Date()),
      // waterLevel has no live source yet, so it is reported but never counted
      services: { ...Object.fromEntries(entries), waterLevel: 'unavailable' },
    },
    { status: status === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
