// TC-LOAD-K6-02: Admin Paginated API & Redis Cache Load Test
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8000';
const ADMIN_EMAIL = __ENV.ADMIN_EMAIL || 'admin@tryon.dev';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || 'Admin@123456';

const overviewLatency = new Trend('admin_overview_duration', true);
const usersPageLatency = new Trend('admin_users_page_duration', true);
const logsPageLatency = new Trend('admin_logs_page_duration', true);

export const options = {
  stages: [
    { duration: __ENV.RAMP_UP || '15s', target: Number(__ENV.VUS || 30) },
    { duration: __ENV.HOLD || '30s', target: Number(__ENV.VUS || 30) },
    { duration: __ENV.RAMP_DOWN || '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    admin_overview_duration: ['p(95)<120'],
    admin_users_page_duration: ['p(95)<150'],
    admin_logs_page_duration: ['p(95)<150'],
  },
};

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  check(res, { 'admin setup login 200': (r) => r.status === 200 });
  return { token: res.json('data.access_token') || '' };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };

  const ovRes = http.get(`${BASE_URL}/api/auth/admin/overview`, { headers });
  overviewLatency.add(ovRes.timings.duration);
  check(ovRes, {
    'overview 200': (r) => r.status === 200,
    'overview has cache_backend': (r) => Boolean(r.json('data.cache_backend')),
  });

  const usersRes = http.get(`${BASE_URL}/api/auth/admin/users?page=1&page_size=10`, { headers });
  usersPageLatency.add(usersRes.timings.duration);
  check(usersRes, {
    'users page 1 200': (r) => r.status === 200,
    'users page_size 10': (r) => r.json('data.page_size') === 10,
  });

  const logsRes = http.get(`${BASE_URL}/api/auth/admin/audit-logs?page=1&page_size=10&search=dang+nhap`, { headers });
  logsPageLatency.add(logsRes.timings.duration);
  check(logsRes, {
    'audit logs page 1 200': (r) => r.status === 200,
  });

  sleep(0.2);
}

export function handleSummary(data) {
  return {
    'report/k6-admin-cache-summary.json': JSON.stringify(data, null, 2),
  };
}
