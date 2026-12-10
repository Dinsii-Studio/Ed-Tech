from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services.auth import SupabaseAuthService
from tests.auth_helpers import (
    FakeJWKS,
    create_access_token,
    generate_ec_keypair,
)
from tests.fakes import FakeDataRepository


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
    )


@pytest.fixture
def client(test_settings: Settings) -> Iterator[TestClient]:
    with TestClient(create_app(test_settings)) as test_client:
        yield test_client


@pytest.fixture
def auth_settings() -> Settings:
    return Settings(
        _env_file=None,
        environment="test",
        cors_origins=["http://localhost:3000"],
        supabase_url="https://test-project.supabase.co",
        supabase_jwt_audience="authenticated",
    )


@pytest.fixture
def jwks_fetcher() -> FakeJWKS:
    return FakeJWKS()


@pytest.fixture
def auth_service(auth_settings: Settings, jwks_fetcher: FakeJWKS) -> SupabaseAuthService:
    return SupabaseAuthService(auth_settings, jwks_fetcher=jwks_fetcher)


@pytest.fixture
def auth_client(auth_settings: Settings, auth_service: SupabaseAuthService) -> Iterator[TestClient]:
    application = create_app(auth_settings, auth_service=auth_service)
    with TestClient(application) as test_client:
        yield test_client


@pytest.fixture
def fake_repository() -> FakeDataRepository:
    return FakeDataRepository()


@pytest.fixture
def data_client(
    auth_settings: Settings,
    auth_service: SupabaseAuthService,
    fake_repository: FakeDataRepository,
) -> Iterator[TestClient]:
    application = create_app(
        auth_settings,
        auth_service=auth_service,
        data_repository=fake_repository,
    )
    with TestClient(application) as test_client:
        yield test_client


@pytest.fixture
def access_token(auth_settings: Settings, jwks_fetcher: FakeJWKS) -> str:
    signing_key = generate_ec_keypair()
    jwks_fetcher.add_key(signing_key, key_id="test-key-1")
    return create_access_token(signing_key, auth_settings, key_id="test-key-1")


@pytest.fixture
def auth_headers(access_token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {access_token}"}
