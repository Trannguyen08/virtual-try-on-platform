"""TC-GOOGLE: OAuth tests with simulated Google provider, not real E2E."""
from datetime import timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from backend.core.config import Settings
from backend.core.errors import AppException
from backend.core.security import utc_now
from backend.db.models import UserRecord
from backend.services import auth_service
from tests.integration.auth.test_auth_api import _make_test_client
from tests.integration.test_orders import postgres_app, shop  # noqa: F401


@pytest.fixture(scope='module')
def keys():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.mark.parametrize('change', ['valid', 'signature', 'issuer', 'audience', 'expired', 'missing_sub', 'unverified'])
def test_signed_token_validation_tc_google_01(keys, monkeypatch, change):
    """TC-GOOGLE-01: real RSA verification rejects malformed Google claims and signatures."""
    settings = Settings(google_client_id='test-client')
    now = utc_now()
    claims = {'iss': 'https://accounts.google.com', 'aud': 'test-client', 'sub': 'subject',
              'iat': now, 'exp': now + timedelta(minutes=5), 'email_verified': True}
    if change == 'issuer': claims['iss'] = 'https://invalid.example'
    if change == 'audience': claims['aud'] = 'other-client'
    if change == 'expired': claims['exp'] = now - timedelta(seconds=1)
    if change == 'missing_sub': del claims['sub']
    if change == 'unverified': claims['email_verified'] = False
    signing_key = rsa.generate_private_key(public_exponent=65537, key_size=2048) if change == 'signature' else keys
    token = jwt.encode(claims, signing_key, algorithm='RS256', headers={'kid': 'test'})
    monkeypatch.setattr(auth_service.GOOGLE_JWKS, 'get_signing_key_from_jwt', lambda _: SimpleNamespace(key=keys.public_key()))
    if change == 'valid':
        assert auth_service.default_google_id_token_verifier(token, settings)['sub'] == 'subject'
    else:
        with pytest.raises(AppException) as exc:
            auth_service.default_google_id_token_verifier(token, settings)
        assert exc.value.status_code == 401


@pytest.fixture
def oauth(tmp_path, monkeypatch):
    claims = {'sub': 'test-sub', 'email': 'test-google@example.test', 'email_verified': True}
    client, app = _make_test_client(tmp_path, google_client_id='test-client', google_verifier=lambda *_: claims.copy())
    def exchange(*args, **kwargs):
        claims['_verifier'] = kwargs['data']['code_verifier']
        return SimpleNamespace(status_code=200, json=lambda: {'id_token': 'simulated'})
    monkeypatch.setattr(auth_service.httpx, 'post', exchange)
    with client:
        yield client, app, claims


def start(client, claims):
    response = client.get('/api/auth/google/login', follow_redirects=False)
    assert response.status_code == 302
    params = parse_qs(urlparse(response.headers['location']).query)
    assert params['code_challenge_method'] == ['S256']
    claims['_challenge'] = params['code_challenge'][0]
    claims['nonce'] = params['nonce'][0]
    return params['state'][0]


def test_callback_session_replay_tc_google_02(oauth):
    """TC-GOOGLE-02: callback, private API, refresh, logout and one-time state."""
    client, app, claims = oauth
    state = start(client, claims)
    response = client.get('/api/auth/google/callback', params={'code': 'simulated', 'state': state}, follow_redirects=False)
    assert response.status_code == 302 and 'google_success' in response.headers['location']
    import base64
    import hashlib
    challenge = base64.urlsafe_b64encode(hashlib.sha256(claims['_verifier'].encode()).digest()).rstrip(b'=').decode()
    assert challenge == claims['_challenge']
    refresh = client.post('/api/auth/refresh')
    assert refresh.status_code == 200
    token = refresh.json()['data']['access_token']
    assert client.get('/api/auth/me', headers={'Authorization': f'Bearer {token}'}).status_code == 200
    assert client.post('/api/auth/logout', headers={'Authorization': f'Bearer {token}'}).status_code == 200
    assert client.get('/api/auth/me', headers={'Authorization': f'Bearer {token}'}).status_code == 401
    assert client.post('/api/auth/refresh').status_code == 401
    client.cookies.set('vfit_google_oauth_state', state, path='/api/auth/google')
    repeat = client.get('/api/auth/google/callback', params={'code': 'simulated', 'state': state}, follow_redirects=False)
    assert 'invalid_state' in repeat.headers['location']


@pytest.mark.parametrize('failure', ['mismatch', 'expired', 'nonce', 'code'])
def test_callback_rejections_tc_google_03(oauth, monkeypatch, failure):
    """TC-GOOGLE-03: state/nonce/code failures never issue refresh cookies."""
    client, app, claims = oauth
    state = start(client, claims)
    if failure == 'expired': app.state.auth_service.consume_google_state(state)
    if failure == 'nonce': claims['nonce'] = 'incorrect'
    if failure == 'code':
        monkeypatch.setattr(auth_service.httpx, 'post', lambda *a, **k: SimpleNamespace(status_code=400))
    response = client.get('/api/auth/google/callback', params={'code': 'simulated', 'state': 'invalid' if failure == 'mismatch' else state}, follow_redirects=False)
    assert response.status_code in (302, 401)
    assert 'vfit_refresh_token' not in response.cookies
    with app.state.sessions() as db:
        assert db.query(UserRecord).filter_by(google_sub='test-sub').count() == 0


@pytest.mark.parametrize('condition', ['email_conflict', 'inactive', 'locked', 'other_sub'])
def test_account_safety_tc_google_04(oauth, condition):
    """TC-GOOGLE-04: no email-only account linking, identity overwrite, or blocked login."""
    client, app, claims = oauth
    with app.state.sessions.begin() as db:
        db.add(UserRecord(id='existing-user', email=claims['email'], full_name='Existing', is_verified=True,
                          is_active=condition != 'inactive', google_sub=('test-sub' if condition in ('inactive', 'locked') else 'other-sub' if condition == 'other_sub' else None),
                          locked_until=utc_now() + timedelta(minutes=5) if condition == 'locked' else None))
    challenge = client.get('/api/auth/google/challenge')
    assert challenge.status_code == 200
    claims['nonce'] = challenge.json()['data']['nonce']
    response = client.post('/api/auth/google', json={'id_token': 'simulated-token'})
    assert response.status_code == (403 if condition in ('inactive', 'locked') else 409)
    with app.state.sessions() as db:
        user = db.get(UserRecord, 'existing-user')
        assert user.google_sub == ('test-sub' if condition in ('inactive', 'locked') else 'other-sub' if condition == 'other_sub' else None)
    assert 'vfit_refresh_token' not in response.cookies


def test_concurrent_state_consume_tc_google_05(oauth):
    """TC-GOOGLE-05: two simultaneous consumers cannot exchange the same OAuth state."""
    from concurrent.futures import ThreadPoolExecutor
    client, app, claims = oauth
    state = start(client, claims)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(app.state.auth_service.consume_google_state, [state, state]))
    assert sum(result is not None for result in results) == 1


def test_expired_state_tc_google_06(oauth, monkeypatch):
    """TC-GOOGLE-06: expired stored state is rejected even if the cookie is replayed."""
    from backend.services import cache_service
    client, app, claims = oauth
    state = start(client, claims)
    now = cache_service.time.monotonic()
    monkeypatch.setattr(cache_service.time, 'monotonic', lambda: now + 301)
    assert app.state.auth_service.consume_google_state(state) is None


def test_concurrent_google_identity_tc_google_07(postgres_app, shop, monkeypatch):
    """TC-GOOGLE-07: concurrent first login cannot create duplicate Google identities."""
    from concurrent.futures import ThreadPoolExecutor
    from dataclasses import replace
    from uuid import uuid4
    client, _ = shop
    service = client.app.state.auth_service
    subject = 'sub-' + uuid4().hex
    claims = {'sub': subject, 'email': subject + '@example.test', 'email_verified': True}
    monkeypatch.setattr(service, 'settings', replace(service.settings, google_client_id='test-client', oauth_state_store='memory'))
    challenges = []
    for token in ['simulated-token-1', 'simulated-token-2']:
        response = client.get('/api/auth/google/challenge')
        assert response.status_code == 200
        challenges.append((token, response.json()['data']['nonce'], response.cookies.get('vfit_google_direct_state')))
    nonces = {token: nonce for token, nonce, _ in challenges}
    monkeypatch.setattr(service, 'google_verifier', lambda token, _: {**claims, 'nonce': nonces[token]})
    def login(entry):
        token, _, state = entry
        return client.post('/api/auth/google', headers={'Cookie': f'vfit_google_direct_state={state}'}, json={'id_token': token})
    if postgres_app:
        with ThreadPoolExecutor(2) as pool:
            responses = list(pool.map(login, challenges))
    else:
        responses = [login(entry) for entry in challenges]
    assert [r.status_code for r in responses] == [200, 200]
    assert responses[0].json()['data']['user']['id'] == responses[1].json()['data']['user']['id']
    with client.app.state.sessions() as db:
        assert db.query(UserRecord).filter_by(google_sub=subject).count() == 1


def test_callback_access_log_redaction_tc_google_08():
    """TC-GOOGLE-08: Uvicorn access logs do not include callback parameters."""
    import logging
    from backend.core.oauth_logging import OAuthCallbackRedaction
    record = logging.LogRecord('uvicorn.access', logging.INFO, '', 0, '%s %s %s %s %s',
                               ('client', 'GET', '/api/auth/google/callback?code=sensitive&state=sensitive', '1.1', 302), None)
    assert OAuthCallbackRedaction().filter(record)
    assert 'sensitive' not in record.getMessage()
