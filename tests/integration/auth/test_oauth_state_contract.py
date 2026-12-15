"""TC-OAUTH-32: one-use nonce and fail-closed state store."""
from dataclasses import replace
from datetime import timedelta

import pytest
from backend.core.config import Settings
from backend.core.errors import AppException
from backend.core.security import utc_now
from backend.db.models import UserRecord
from tests.integration.auth.test_auth_api import _make_test_client


def test_direct_challenge_single_use_tc_oauth32_01(tmp_path):
    """TC-OAUTH32-01: wrong nonce, reused state and missing challenge cannot create a session."""
    claims = {'sub': 'direct-sub', 'email': 'direct@example.test', 'email_verified': True}
    client, app = _make_test_client(tmp_path, google_client_id='client', google_verifier=lambda *_: claims.copy())
    with client:
        assert client.post('/api/auth/google', json={'id_token': 'simulated-token'}).status_code == 401
        challenge = client.get('/api/auth/google/challenge')
        assert challenge.status_code == 200
        state = challenge.cookies.get('vfit_google_direct_state')
        claims['nonce'] = 'wrong'
        assert client.post('/api/auth/google', json={'id_token': 'simulated-token'}).status_code == 401
        claims['nonce'] = challenge.json()['data']['nonce']
        client.cookies.set('vfit_google_direct_state', state, path='/api/auth/google')
        assert client.post('/api/auth/google', json={'id_token': 'simulated-token'}).status_code == 401
        with app.state.sessions() as db:
            assert db.query(UserRecord).filter_by(google_sub='direct-sub').count() == 0


def test_oauth_redis_fail_closed_tc_oauth32_02(tmp_path):
    """TC-OAUTH32-02: missing or failed Redis never falls back for OAuth state."""
    client, app = _make_test_client(tmp_path, google_client_id='client')
    service = app.state.auth_service
    service.settings = replace(service.settings, oauth_state_store='redis')
    with client:
        assert client.get('/api/auth/google/login', follow_redirects=False).status_code == 503
        assert client.get('/api/auth/google/challenge').status_code == 503
    with pytest.raises(ValueError):
        Settings(app_env='staging', oauth_state_store='memory')
    class OfflineRedis:
        def setex(self, *args):
            raise TimeoutError('simulated timeout')
        def getdel(self, *args):
            raise TimeoutError('simulated timeout')
    service.cache._redis = OfflineRedis()
    with pytest.raises(AppException) as error:
        service.create_google_direct_challenge()
    assert error.value.status_code == 503
    with pytest.raises(AppException) as error:
        service.consume_google_direct_challenge('synthetic-state')
    assert error.value.status_code == 503


def test_locked_session_cannot_refresh_tc_oauth32_03(tmp_path):
    """TC-OAUTH32-03: a lock prevents already-issued access and refresh tokens."""
    from tests.integration.auth.test_auth_api import _direct_google_login
    client, app = _make_test_client(tmp_path, google_client_id='client', google_verifier=lambda *_: {
        'sub': 'lock-sub', 'email': 'lock@example.test', 'email_verified': True})
    with client:
        response = _direct_google_login(client, app, 'simulated-token')
        assert response.status_code == 200
        token = response.json()['data']['access_token']
        user_id = response.json()['data']['user']['id']
        with app.state.sessions.begin() as db:
            db.get(UserRecord, user_id).locked_until = utc_now() + timedelta(minutes=5)
        assert client.get('/api/auth/me', headers={'Authorization': 'Bearer ' + token}).status_code == 401
        assert client.post('/api/auth/refresh').status_code == 401
