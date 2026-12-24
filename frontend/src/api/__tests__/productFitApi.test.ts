// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateExternalFit, evaluateProductFit, productFitZones } from '../productFitApi';
import { manualFitMeasurement } from '../../components/tryon/FitMeasurementForm';
import { tryonApi } from '../tryonApi';

describe('Fit v2 API integration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('TC-FIT-V2-07 preserves demo-disabled errors without fabricating fit', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, json: async () => ({
      data: null, error: { message: 'Legacy mock try-on requires demo mode' },
    }) });
    vi.stubGlobal('fetch', fetch);
    await expect(tryonApi.fitAndPoll('body', 'demo-tshirt', 'M')).rejects.toThrow('requires demo mode');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('TC-FIT-V2-05 sends explicit body provenance and reads insufficient data', async () => {
    const result = { status: 'insufficient_data', fit_score: null, region_evaluations: {},
      body_measurements: {}, garment_specs: {} };
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: result }) });
    vi.stubGlobal('fetch', fetch);
    const measurements = { waist: manualFitMeasurement('waist', 80, 'waistband_mid_rise') };
    const fit = await evaluateProductFit('body', 'product', '32', new AbortController().signal,
      measurements, 'slim');
    expect(fetch.mock.calls[0][0]).toMatch(/\/api\/fit\/v2\/evaluate$/);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      body_id: 'body', product_id: 'product', size: '32', body_measurements: measurements,
      use_body_model: true, fit_preference: 'slim',
    });
    expect(fit.fit_score).toBeNull();
    expect(productFitZones(fit)).toEqual([]);
  });

  it('TC-FIT-V2-06 submits a manual garment chart and retains tight region', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: {
      region_evaluations: { hip: 'Too Tight' }, body_measurements: { hip: 96 },
      garment_specs: { hip: 92 }, diagnostics: { hip_ease_cm: -4 },
    } }) });
    vi.stubGlobal('fetch', fetch);
    const fit = await evaluateExternalFit('body', 'pants', '32', new AbortController().signal,
      { hip: manualFitMeasurement('hip', 96, 'full_hip') }, 'regular',
      { '32': { hip: manualFitMeasurement('hip', 92, 'full_hip') } });
    expect(fetch.mock.calls[0][0]).toMatch(/\/api\/fit\/v2\/external$/);
    expect(productFitZones(fit)[0]).toMatchObject({ id: 'hip', status: 'tight', easeCm: -4 });
  });
});
