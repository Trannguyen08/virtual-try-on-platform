// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGarmentGeneration,
  getGarmentGeneration,
  getGarmentJob,
} from '../api/garment3d';

describe('garment3d API client unit tests', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('TC-FE-UNIT-04 submits multipart FormData with garment_type and scale reference', async () => {
    localStorage.setItem('vfit_auth_token', 'user-jwt-token');
    localStorage.setItem(
      'vfit_auth_user',
      JSON.stringify({ id: 'u1', email: 'user@tryon.dev', name: 'User', role: 'user', provider: 'local', isVerified: true }),
    );
    let capturedBody: FormData | null = null;
    let capturedAuth: string | null = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        capturedBody = init?.body as FormData;
        capturedAuth = new Headers(init?.headers).get('Authorization');
        return new Response(
          JSON.stringify({
            job_id: 'job_123',
            generation_id: 'gen_123',
            input_mode: 'single_view',
            received_views: ['front'],
            status: 'queued',
            poll_url: '/garment3d/jobs/job_123',
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const file = new File([new Uint8Array([137, 80, 78, 71])], 'shirt.png', { type: 'image/png' });
    const res = await createGarmentGeneration(
      { front: file },
      { garmentType: 'tshirt', referenceMeasurement: 'chest_cm', referenceValueCm: 96 },
    );

    expect(res.job_id).toBe('job_123');
    expect(capturedAuth).toBe('Bearer user-jwt-token');
    expect(capturedBody).toBeInstanceOf(FormData);
    expect(capturedBody!.get('garment_type')).toBe('tshirt');
    expect(capturedBody!.get('reference_measurement')).toBe('chest_cm');
    expect(capturedBody!.get('reference_value_cm')).toBe('96');
  });

  it('TC-FE-UNIT-05 resolves relative GLB/thumbnail URLs and surfaces backend error messages', async () => {
    localStorage.setItem('vfit_auth_token', 'user-jwt-token');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const s = String(url);
        if (s.includes('/garment3d/jobs/bad_job')) {
          return new Response(
            JSON.stringify({ detail: { code: 'JOB_NOT_FOUND', message: 'Không tìm thấy job' } }),
            { status: 404, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            id: 'gen_abc',
            status: 'completed',
            input_mode: 'single_view',
            views: ['front'],
            assets: {
              glb_url: '/garment3d/artifacts/gen_abc/model.glb',
              thumbnail_url: '/garment3d/artifacts/gen_abc/thumbnail.png',
              metadata_url: '/garment3d/artifacts/gen_abc/garment-metadata.json',
            },
            mesh: null,
            garment: null,
            warnings: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const gen = await getGarmentGeneration('gen_abc');
    expect(gen.assets?.glb_url).toMatch(/^https?:\/\/.+\/garment3d\/artifacts\/gen_abc\/model\.glb$/);
    expect(gen.assets?.thumbnail_url).toMatch(/\/thumbnail\.png$/);

    await expect(getGarmentJob('bad_job')).rejects.toThrow('Không tìm thấy job');
  });
});
