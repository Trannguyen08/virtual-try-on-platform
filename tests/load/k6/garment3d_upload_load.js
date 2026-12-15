// TC-LOAD-K6-03: Garment 2D-to-3D Upload & Job Polling Load Test
import http from 'k6/http';
import { check, sleep } from 'k6';
import encoding from 'k6/encoding';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8000';
const USER_EMAIL = __ENV.USER_EMAIL || 'user@tryon.dev';
const USER_PASSWORD = __ENV.USER_PASSWORD || 'User@123456';

// Minimal valid 1x1 PNG (or pass a real sample via -e SAMPLE_PNG_PATH)
const FALLBACK_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_PNG_BYTES = __ENV.SAMPLE_PNG_PATH
  ? open(__ENV.SAMPLE_PNG_PATH, 'b')
  : encoding.b64decode(FALLBACK_PNG_B64, 'std');

const uploadLatency = new Trend('garment3d_upload_duration', true);
const pollLatency = new Trend('garment3d_poll_duration', true);

export const options = {
  stages: [
    { duration: __ENV.RAMP_UP || '10s', target: Number(__ENV.VUS || 10) },
    { duration: __ENV.HOLD || '20s', target: Number(__ENV.VUS || 10) },
    { duration: __ENV.RAMP_DOWN || '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    garment3d_upload_duration: ['p(95)<600'],
    garment3d_poll_duration: ['p(95)<200'],
  },
};

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: USER_EMAIL, password: USER_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(res, { 'garment3d setup login 200': (r) => r.status === 200 });
  return { token: res.json('data.access_token') || '' };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const payload = {
    front: http.file(SAMPLE_PNG_BYTES, 'shirt.png', 'image/png'),
    garment_type: 'tshirt',
  };

  const createRes = http.post(`${BASE_URL}/garment3d/generations`, payload, { headers });
  uploadLatency.add(createRes.timings.duration);
  const okCreate = check(createRes, {
    'POST /garment3d/generations 202': (r) => r.status === 202,
  });

  if (okCreate) {
    const pollUrl = createRes.json('poll_url');
    const pollRes = http.get(`${BASE_URL}${pollUrl}`, { headers });
    pollLatency.add(pollRes.timings.duration);
    check(pollRes, {
      'GET poll_url 200': (r) => r.status === 200,
    });
  }

  sleep(0.3);
}

export function handleSummary(data) {
  return {
    'report/k6-garment3d-summary.json': JSON.stringify(data, null, 2),
  };
}
