import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(engine, session):
    from sqlalchemy.orm import sessionmaker
    from app.main import app
    from app.db import get_db

    factory = sessionmaker(bind=engine)

    def override_get_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def auth_header(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_register_and_login(client):
    r = client.post("/api/auth/register", json={"username": "alice", "password": "secret123"})
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["username"] == "alice"
    assert body["token"]

    r = client.post("/api/auth/login", json={"username": "alice", "password": "secret123"})
    assert r.status_code == 200
    token = r.json()["token"]

    r = client.get("/api/auth/me", headers=auth_header(token))
    assert r.status_code == 200
    assert r.json()["username"] == "alice"


def test_duplicate_username(client):
    payload = {"username": "bob", "password": "secret123"}
    assert client.post("/api/auth/register", json=payload).status_code == 201
    r = client.post("/api/auth/register", json=payload)
    assert r.status_code == 409
    assert r.json() == {"detail": "用户名已被占用"}


def test_wrong_password(client):
    client.post("/api/auth/register", json={"username": "carol", "password": "secret123"})
    r = client.post("/api/auth/login", json={"username": "carol", "password": "wrongpass1"})
    assert r.status_code == 401
    assert r.json() == {"detail": "用户名或密码错误"}


def test_short_password(client):
    r = client.post("/api/auth/register", json={"username": "dave", "password": "123"})
    assert r.status_code == 422


def test_me_with_bad_token(client):
    r = client.get("/api/auth/me", headers=auth_header("abc"))
    assert r.status_code == 401
    assert r.json() == {"detail": "登录已失效，请重新登录"}
