"""TC-OAUTH-32B: browser isolation, cookies, CORS and replay."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient
import pytest
import jwt
from backend.core.config import Settings
from backend.core.errors import AppException
from backend.core.security import utc_now
from tests.integration.auth.test_google_oauth_hardening import keys  # noqa: F401
from tests.integration.auth.test_auth_api import _make_test_client
from backend.services import auth_service


def test_direct_cross_session_replay_tc_oauth32b_01(tmp_path):
    """TC-OAUTH32B-01: token A cannot authenticate with cookie B or be replayed."""
    claims = {}
    client_a, app = _make_test_client(tmp_path, google_client_id='test-client', google_verifier=lambda token, _: claims[token])
    with client_a:
        client_b = TestClient(app)
        a = client_a.get('/api/auth/google/challenge')
        b = client_b.get('/api/auth/google/challenge')
        claims['token-A-test'] = {'sub': 'sub-a', 'email': 'a@example.test', 'email_verified': True, 'nonce': a.json()['data']['nonce']}
        assert client_b.post('/api/auth/google', json={'id_token': 'token-A-test'}).status_code == 401
        accepted = client_a.post('/api/auth/google', json={'id_token': 'token-A-test'})
        assert accepted.status_code == 200
        assert accepted.json()['data']['user']['role'] == 'user'
        assert client_a.post('/api/auth/google', json={'id_token': 'token-A-test'}).status_code == 401
        replacement = client_b.get('/api/auth/google/challenge')
        assert replacement.status_code == 200
        assert client_b.post('/api/auth/google', json={'id_token': 'token-A-test'}).status_code == 401
        assert b.json()['data']['nonce'] != a.json()['data']['nonce']


def test_code_cross_session_replay_tc_oauth32b_02(tmp_path, monkeypatch):
    """TC-OAUTH32B-02: A's state and B's cookie cannot be mixed and A's callback is one-use."""
    claims = {}
    client_a, app = _make_test_client(tmp_path, google_client_id='test-client', google_verifier=lambda *_: claims.copy())
    monkeypatch.setattr(auth_service.httpx, 'post', lambda *a, **k: SimpleNamespace(status_code=200, json=lambda: {'id_token': 'simulated'}))
    with client_a:
        client_b = TestClient(app)
        a = client_a.get('/api/auth/google/login', follow_redirects=False)
        b = client_b.get('/api/auth/google/login', follow_redirects=False)
        a_params = parse_qs(urlparse(a.headers['location']).query)
        b_params = parse_qs(urlparse(b.headers['location']).query)
        assert a_params['state'] != b_params['state']
        assert a_params['code_challenge_method'] == ['S256']
        claims.update(sub='sub-a', email='a@example.test', email_verified=True, nonce=a_params['nonce'][0])
        params = {'code': 'simulated', 'state': a_params['state'][0]}
        crossed = client_b.get('/api/auth/google/callback', params=params, follow_redirects=False)
        assert 'state_mismatch' in crossed.headers['location']
        state_cookie = a.cookies.get('vfit_google_oauth_state')
        first = client_a.get('/api/auth/google/callback', params=params, follow_redirects=False)
        assert 'google_success' in first.headers['location']
        client_a.cookies.set('vfit_google_oauth_state', state_cookie, path='/api/auth/google')
        replay = client_a.get('/api/auth/google/callback', params=params, follow_redirects=False)
        assert 'invalid_state' in replay.headers['location']


def test_cookie_origin_cors_tc_oauth32b_03(tmp_path):
    """TC-OAUTH32B-03: state cookies have safe attributes, CORS and cookie writes check origins."""
    client, app = _make_test_client(tmp_path, google_client_id='test-client')
    with client:
        origin = app.state.settings.cors_origins[0]
        login = client.get('/api/auth/google/login', follow_redirects=False)
        cookie = login.headers['set-cookie'].lower()
        assert 'httponly' in cookie and 'samesite=lax' in cookie and 'max-age=300' in cookie
        assert 'path=/api/auth/google' in cookie
        challenge = client.get('/api/auth/google/challenge')
        assert 'samesite=strict' in challenge.headers['set-cookie'].lower()
        preflight = client.options('/api/auth/refresh', headers={'Origin': origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'})
        assert preflight.status_code == 200 and preflight.headers['access-control-allow-origin'] == origin
        assert preflight.headers['access-control-allow-credentials'] == 'true'
        blocked = client.post('/api/auth/refresh', headers={'Origin': 'https://untrusted.example'})
        assert blocked.status_code == 403
        assert 'access-control-allow-origin' not in blocked.headers
        assert client.post('/api/auth/logout', headers={'Sec-Fetch-Site': 'cross-site'}).status_code == 403


def test_direct_same_challenge_concurrent_tc_oauth32b_04(tmp_path):
    """TC-OAUTH32B-04: two simultaneous posts with one challenge issue one session."""
    claims = {'sub': 'race', 'email': 'race@example.test', 'email_verified': True}
    client, _ = _make_test_client(tmp_path, google_client_id='test-client', google_verifier=lambda *_: claims.copy())
    with client:
        challenge = client.get('/api/auth/google/challenge')
        claims['nonce'] = challenge.json()['data']['nonce']
        state = challenge.cookies.get('vfit_google_direct_state')
        def run(_):
            return client.post('/api/auth/google', headers={'Cookie': f'vfit_google_direct_state={state}'}, json={'id_token': 'test-token'})
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(run, range(2)))
        assert sorted(r.status_code for r in results) == [200, 401]


def test_secure_cookie_configuration_tc_oauth32b_07(tmp_path):
    """TC-OAUTH32B-07: secure cookie policy is enforced and included in response headers."""
    with pytest.raises(ValueError, match='COOKIE_SECURE'):
        Settings(app_env='staging', cookie_secure=False, oauth_state_store='redis')
    client, app = _make_test_client(tmp_path, google_client_id='test-client')
    app.state.settings = replace(app.state.settings, cookie_secure=True)
    with client:
        response = client.get('/api/auth/google/login', follow_redirects=False)
        assert response.status_code == 302
        cookie = response.headers['set-cookie'].lower()
        assert 'secure' in cookie and 'httponly' in cookie and 'samesite=lax' in cookie


@pytest.mark.parametrize('mode', ['wrong_algorithm', 'unknown_key', 'wrong_azp'])
def test_google_algorithm_and_azp_tc_oauth32b_09(keys, monkeypatch, mode):
    """TC-OAUTH32B-09: arbitrary algorithms, unknown keys and wrong authorized parties fail."""
    now = utc_now()
    claims = {'iss': 'https://accounts.google.com', 'aud': 'test-client', 'sub': 'subject',
              'iat': now, 'exp': now + timedelta(minutes=5), 'email_verified': True}
    if mode == 'wrong_azp':
        claims['azp'] = 'other-client'
    if mode == 'wrong_algorithm':
        token = jwt.encode(claims, 'untrusted-key', algorithm='HS256', headers={'kid': 'test'})
    else:
        token = jwt.encode(claims, keys, algorithm='RS256', headers={'kid': 'test'})
    def select_key(_):
        if mode == 'unknown_key':
            raise jwt.PyJWKClientError('no matching key')
        return SimpleNamespace(key=keys.public_key())
    monkeypatch.setattr(auth_service.GOOGLE_JWKS, 'get_signing_key_from_jwt', select_key)
    with pytest.raises(AppException) as exc:
        auth_service.default_google_id_token_verifier(token, Settings(google_client_id='test-client'))
    assert exc.value.status_code == 401


@pytest.mark.parametrize('case', ['small_skew', 'large_skew', 'expired', 'future_nbf', 'invalid_iat'])
def test_google_iat_clock_skew_tc_oauth32b_10(keys, monkeypatch, case):
    """TC-OAUTH32B-10: allow small iat skew while rejecting expired and premature tokens."""
    now = utc_now()
    claims = {'iss': 'https://accounts.google.com', 'aud': 'test-client', 'sub': 'subject',
              'iat': now + timedelta(seconds=3), 'exp': now + timedelta(minutes=5),
              'email_verified': True}
    if case == 'large_skew':
        claims['iat'] = now + timedelta(seconds=60)
    elif case == 'expired':
        claims['iat'] = now - timedelta(minutes=5)
        claims['exp'] = now - timedelta(seconds=1)
    elif case == 'future_nbf':
        claims['nbf'] = now + timedelta(seconds=60)
    elif case == 'invalid_iat':
        claims['iat'] = 'invalid'
    token = jwt.encode(claims, keys, algorithm='RS256', headers={'kid': 'test'})
    monkeypatch.setattr(auth_service.GOOGLE_JWKS, 'get_signing_key_from_jwt',
                        lambda _: SimpleNamespace(key=keys.public_key()))
    if case == 'small_skew':
        assert auth_service.default_google_id_token_verifier(token, Settings(google_client_id='test-client'))['sub'] == 'subject'
    else:
        with pytest.raises(AppException) as exc:
            auth_service.default_google_id_token_verifier(token, Settings(google_client_id='test-client'))
        assert exc.value.error.code == 'INVALID_GOOGLE_TOKEN'


def test_google_callback_small_clock_skew_tc_oauth32b_11(tmp_path, keys, monkeypatch):
    """TC-OAUTH32B-11: a signed Google-like token with a small iat skew completes the callback."""
    client, _ = _make_test_client(tmp_path, google_client_id='test-client',
                                  google_verifier=auth_service.default_google_id_token_verifier)
    monkeypatch.setattr(auth_service.GOOGLE_JWKS, 'get_signing_key_from_jwt',
                        lambda _: SimpleNamespace(key=keys.public_key()))
    with client:
        start = client.get('/api/auth/google/login', follow_redirects=False)
        params = parse_qs(urlparse(start.headers['location']).query)
        now = utc_now()
        claims = {'iss': 'https://accounts.google.com', 'aud': 'test-client',
                  'sub': 'synthetic-clock-skew-user', 'email': 'clock-skew@example.com',
                  'email_verified': True, 'nonce': params['nonce'][0],
                  'iat': now + timedelta(seconds=3), 'exp': now + timedelta(minutes=5)}
        token = jwt.encode(claims, keys, algorithm='RS256', headers={'kid': 'test'})
        monkeypatch.setattr(auth_service.httpx, 'post',
                            lambda *a, **k: SimpleNamespace(status_code=200, json=lambda: {'id_token': token}))
        callback = client.get('/api/auth/google/callback',
                              params={'code': 'synthetic-code', 'state': params['state'][0]},
                              follow_redirects=False)
        assert callback.status_code == 302
        assert 'google_success' in callback.headers['location']
        assert client.post('/api/auth/refresh').status_code == 200
