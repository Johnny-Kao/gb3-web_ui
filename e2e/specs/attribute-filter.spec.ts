import {test, expect, describeA11y} from '../fixtures';
import {installResourceBenchmark} from '../utils/resource-benchmark';

installResourceBenchmark(test);
const isCandidate = process.env['GB3_BENCHMARK_VARIANT'] === 'candidate';

test.describe('Attribute filters', () => {
  test('triggers new WMS requests when attribute filters are applied', async ({
    page,
    useHar,
    captureConsole,
    openUrlWithCoordinates,
    selectTopic,
    clickMapInTheList,
  }) => {
    await useHar();
    captureConsole();

    const images: {service: string; url: string; timestamped: boolean}[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (
        url.hostname === 'wms.zh.ch' &&
        [...url.searchParams].some(([key, value]) => key.toLowerCase() === 'request' && value.toLowerCase() === 'getmap')
      ) {
        images.push({service: url.pathname, url: url.toString(), timestamped: url.searchParams.has('_ts')});
      }
    });
    await openUrlWithCoordinates('2702604', '1241901');

    await selectTopic('Raumplanung, Zonenpläne');

    await clickMapInTheList('Gebäudealter');

    await page.waitForLoadState('networkidle');

    await page.locator('div.active-map-item-header [data-test-id="show-layers-of-the-map"] mat-icon').click({force: true});

    await page.getByText('Einstellungen').click();
    await page.getByText('Attributfilter').click();

    await expect(page.getByRole('heading', {name: 'Gebäudealter'})).toBeVisible();

    const [request1] = await Promise.all([
      page.waitForRequest((req) => req.url().startsWith('https://wms.zh.ch/StatGebAlterZH')),
      page.getByText('Gewerbe und Verwaltung').click({force: true}),
    ]);
    expect(request1).toBeTruthy();

    const [request2] = await Promise.all([
      page.waitForRequest((req) => req.url().startsWith('https://wms.zh.ch/StatGebAlterZH')),
      page.getByText('Andere').click({force: true}),
    ]);
    expect(request2).toBeTruthy();
    await page.waitForLoadState('networkidle');
    const firstThematic = images.find((image) => image.service === '/StatGebAlterZH');
    expect(firstThematic).toBeDefined();
    expect(firstThematic?.timestamped).toBe(!isCandidate);
    console.log('GB3_WMS_METRIC ' + JSON.stringify({variant: process.env['GB3_BENCHMARK_VARIANT'], firstThematicTimestamped: firstThematic?.timestamped, imageRequests: images.length, duplicateExactUrls: images.length - new Set(images.map(image => image.url)).size}));
    expect(new URL(request1.url()).searchParams.has('_ts')).toBe(true);
    expect(new URL(request2.url()).searchParams.has('_ts')).toBe(true);
  });

  describeA11y(() => {
    test('has no detectable accessibility violations while showing the attribute filter', async ({
      page,
      useHar,
      captureConsole,
      openUrlWithCoordinates,
      selectTopic,
      clickMapInTheList,
      checkA11y,
    }) => {
      await useHar();
      captureConsole();

      await openUrlWithCoordinates('2702604', '1241901');
      await selectTopic('Raumplanung, Zonenpläne');
      await clickMapInTheList('Gebäudealter');
      await page.waitForLoadState('networkidle');

      await page.locator('div.active-map-item-header [data-test-id="show-layers-of-the-map"] mat-icon').click({force: true});
      await page.getByText('Einstellungen').click();
      await page.getByText('Attributfilter').click();
      await expect(page.getByRole('heading', {name: 'Gebäudealter'})).toBeVisible();

      await checkA11y();
    });
  });
});
