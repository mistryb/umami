import { describe, expect, it } from 'vitest';
import { mapLimit, mergeMetrics, mergeSeries, sumStats, toStats } from './overview';

describe('overview', () => {
  it('reads database rows as numbers', () => {
    expect(toStats({ pageviews: BigInt(5), visitors: '3', visits: 4 } as any)).toEqual({
      pageviews: 5,
      visitors: 3,
      visits: 4,
      bounces: 0,
      totaltime: 0,
    });
    expect(toStats(undefined).pageviews).toBe(0);
  });

  it('adds stats across websites', () => {
    const a = { pageviews: 10, visitors: 4, visits: 5, bounces: 2, totaltime: 100 };
    const b = { pageviews: 1, visitors: 1, visits: 1, bounces: 1, totaltime: 0 };

    expect(sumStats([a, b])).toEqual({
      pageviews: 11,
      visitors: 5,
      visits: 6,
      bounces: 3,
      totaltime: 100,
    });
    expect(sumStats([]).visits).toBe(0);
  });

  it('adds series bucket by bucket, in order', () => {
    expect(
      mergeSeries([
        [
          { x: '2026-12-02 00:00:00', y: 2 },
          { x: '2026-12-01 00:00:00', y: 1 },
        ],
        [{ x: '2026-12-01 00:00:00', y: '3' }],
      ]),
    ).toEqual([
      { x: '2026-12-01 00:00:00', y: 4 },
      { x: '2026-12-02 00:00:00', y: 2 },
    ]);
  });

  it('merges metrics by label and keeps the top rows', () => {
    const result = mergeMetrics(
      [
        {
          websiteId: 'a',
          rows: [
            { x: 'google.com', y: 5 },
            { x: 'bing.com', y: 1 },
          ],
        },
        {
          websiteId: 'b',
          rows: [
            { x: 'google.com', y: 2 },
            { x: 'x.com', y: 3 },
          ],
        },
      ],
      2,
    );

    expect(result).toEqual([
      { x: 'google.com', y: 7, websiteId: undefined },
      { x: 'x.com', y: 3, websiteId: 'b' },
    ]);
  });

  it('labels rows per website when asked', () => {
    const domains: Record<string, string> = { a: 'one.com', b: 'two.com' };
    const result = mergeMetrics(
      [
        { websiteId: 'a', rows: [{ x: '/', y: 5 }] },
        { websiteId: 'b', rows: [{ x: '/', y: 2 }] },
      ],
      10,
      (x, id) => `${domains[id]}${x}`,
    );

    expect(result.map(row => row.x)).toEqual(['one.com/', 'two.com/']);
  });

  it('runs at most `limit` tasks at once and keeps order', async () => {
    let running = 0;
    let peak = 0;
    const result = await mapLimit([30, 10, 20, 5], 2, async ms => {
      running++;
      peak = Math.max(peak, running);
      await new Promise(resolve => setTimeout(resolve, ms));
      running--;
      return ms * 2;
    });

    expect(result).toEqual([60, 20, 40, 10]);
    expect(peak).toBe(2);
  });
});
