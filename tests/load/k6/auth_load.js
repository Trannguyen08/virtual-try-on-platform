// TC-LOAD-K6-01: Auth Load Test (Login -> /api/auth/me -> /api/auth/refresh)
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8000';
const USER_EMAIL = __ENV.USER_EMAIL || 'user@tryon.dev';
const USER_PASSWORD = __ENV.USER_PASSWORD || 'User@123456';

const loginLatency = new Trend('auth_login_duration', true);
const meLatency = new Trend('auth_me_duration', true);

export const options = {
  stages: [
    { duration: __ENV.RAMP_UP || '15s', target: Number(__ENV.VUS || 20) },
    { duration: __ENV.HOLD || '30s', target: Number(__ENV.VUS || 20) },
    { duration: __ENV.RAMP_DOWN || '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    auth_me_duration: ['p(95)<150'],
    auth_login_duration: ['p(95)<1200'],
  },
};

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: USER_EMAIL, password: USER_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(res, { 'setup login 200': (r) => r.status === 200 });
  const body = res.json();
  return { token: body?.data?.access_token || '' };
}

export default function (data) {
  const authHeaders = { Authorization: `Bearer ${data.token}` };

  // 80% /api/auth/me reads
  const meRes = http.get(`${BASE_URL}/api/auth/me`, { headers: authHeaders });
  meLatency.add(meRes.timings.duration);
  check(meRes, {
    'GET /api/auth/me 200': (r) => r.status === 200,
    'me has user email': (r) => r.json('data.email') === USER_EMAIL,
  });

  // 20% full login check
  if (Math.random() < 0.2) {
    const loginRes = http.post(
      `${BASE_URL}/api/auth/login`,
      JSON.stringify({ email: USER_EMAIL, password: USER_PASSWORD }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    loginLatency.add(loginRes.timings.duration);
    check(loginRes, { 'POST /api/auth/login 200': (r) => r.status === 200 });
  }

  sleep(0.25);
}

export function handleSummary(data) {
  return {
    'report/k6-auth-summary.json': JSON.stringify(data, null, 2),
  };
}
