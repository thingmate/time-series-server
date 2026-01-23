import { sValidator } from '@hono/standard-validator';
import { computeNumberTimeSeriesDerivative, TimeSeries } from '@thingmate/time-series';
import { Hono, type HonoRequest } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { prettyJSON } from 'hono/pretty-json';
import * as z from 'zod';

import { type TimeSeriesAuthTokenDatabaseActionRight } from './types/time-series-auth-token-database-action-right.ts';

export interface CreateTimeSeriesEndpointsOptions {
  readonly type: 'number' | 'text';
  readonly verifyAccess: VerifyTimeSeriesAccessFunction;
  readonly getTimeSeries: GetTimeSeriesFunction;
}

export interface VerifyTimeSeriesAccessFunction {
  (
    req: HonoRequest,
    action: TimeSeriesAuthTokenDatabaseActionRight,
  ): PromiseLike<boolean> | boolean;
}

export interface GetTimeSeriesFunction {
  (req: HonoRequest): PromiseLike<TimeSeries<any>> | TimeSeries<any>;
}

export function createTimeSeriesEndpoints({
  type,
  verifyAccess,
  getTimeSeries,
}: CreateTimeSeriesEndpointsOptions) {
  const verify = async (req: HonoRequest, action: TimeSeriesAuthTokenDatabaseActionRight) => {
    if (!(await verifyAccess(req, action))) {
      throw new HTTPException(401, {
        message: `Unauthorized.`,
      });
    }
  };

  const app = new Hono()
    .use(prettyJSON())
    .get(
      '',
      sValidator(
        'query',
        z.strictObject({
          pretty: z.literal('').optional(),
          from: z.coerce.number().optional().default(Number.NEGATIVE_INFINITY),
          to: z.coerce.number().optional().default(Number.POSITIVE_INFINITY),
          asc: z.stringbool().optional().default(true),
        }),
      ),
      async (c) => {
        await verify(c.req, 'select');

        const { from, to, asc } = c.req.valid('query');

        await using series = await getTimeSeries(c.req);

        return c.json(
          await series.select({
            from,
            to,
            asc,
          }),
        );
      },
    )
    .post(
      '',
      sValidator(
        'json',
        z.array(
          z.strictObject({
            time: z.number(),
            value: type === 'number' ? z.number() : z.string(),
          }),
        ),
      ),
      async (c) => {
        await verify(c.req, 'insert');

        const entries = c.req.valid('json');

        await using series = await getTimeSeries(c.req);

        await series.insert(entries);

        return c.text('');
      },
    )
    .delete(
      '',
      sValidator(
        'query',
        z.strictObject({
          from: z.coerce.number().optional().default(Number.NEGATIVE_INFINITY),
          to: z.coerce.number().optional().default(Number.POSITIVE_INFINITY),
        }),
      ),
      async (c) => {
        await verify(c.req, 'delete');

        const { from, to } = c.req.valid('query');

        await using series = await getTimeSeries(c.req);

        await series.delete({
          from,
          to,
        });

        return c.text('');
      },
    );

  if (type === 'number') {
    app.get(
      'derivative',
      sValidator(
        'query',
        z.strictObject({
          pretty: z.literal('').optional(),
          from: z.coerce.number().optional().default(Number.NEGATIVE_INFINITY),
          to: z.coerce.number().optional().default(Number.POSITIVE_INFINITY),
          asc: z.stringbool().optional().default(true),
          time: z.enum(['start', 'end', 'mean']).optional().default('start'),
        }),
      ),
      async (c) => {
        await verify(c.req, 'select');

        const { from, to, asc, time } = c.req.valid('query');

        await using series = await getTimeSeries(c.req);

        return c.json(
          computeNumberTimeSeriesDerivative(
            await series.select({
              from,
              to,
              asc,
            }),
            {
              time,
            },
          ),
        );
      },
    );
  }

  return app;
}
