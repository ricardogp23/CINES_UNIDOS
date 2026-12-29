from __future__ import annotations

import os
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

import app.models  # noqa: F401 - Registra todos los modelos en Base.metadata
from app.core.cache import catalog_cache, dashboard_cache
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models.enums import RolEmpleado
from app.models.operaciones import Cine, Sala
from app.models.personal import Empleado

TEST_DATABASE_URL = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql+psycopg2://cines_user:cines_pass@localhost:5432/cines_test_db",
)

test_engine = create_engine(
    TEST_DATABASE_URL,
    pool_pre_ping=True,
    future=True,
)

TestingSessionLocal = sessionmaker(
    bind=test_engine,
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
    class_=Session,
)


def _truncate_all_tables() -> None:
    table_names = [table.name for table in reversed(Base.metadata.sorted_tables)]
    if not table_names:
        return
    joined = ", ".join(f'"{name}"' for name in table_names)
    with test_engine.begin() as conn:
        conn.execute(text(f"TRUNCATE TABLE {joined} RESTART IDENTITY CASCADE"))


@pytest.fixture(scope="session", autouse=True)
def prepare_test_database() -> Generator[None, None, None]:
    """Crea el esquema limpio en cines_test_db al inicio y lo limpia al finalizar."""
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)
    test_engine.dispose()


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    """Provee una sesión aislada por test y limpia las tablas antes y después."""
    dashboard_cache.clear()
    catalog_cache.clear()
    _truncate_all_tables()
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        dashboard_cache.clear()
        catalog_cache.clear()
        _truncate_all_tables()


@pytest.fixture()
def empleado_gerente(db_session: Session) -> Empleado:
    emp = Empleado(
        nombre="Admin Test",
        email="admin.test@cines.local",
        rol=RolEmpleado.GERENTE,
        password_hash=hash_password("Admin123!"),
        activo=True,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


@pytest.fixture()
def client(
    db_session: Session,
    empleado_gerente: Empleado,
) -> Generator[TestClient, None, None]:
    """TestClient autenticado como gerente por defecto para los flujos de negocio."""

    def override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    token = create_access_token(
        subject=str(empleado_gerente.id),
        rol=empleado_gerente.rol.value,
    )
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app, headers={"Authorization": f"Bearer {token}"}) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture()
def raw_client(db_session: Session) -> Generator[TestClient, None, None]:
    """TestClient sin credenciales por defecto para probar 401, login y RBAC."""

    def override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture()
def cine_base(db_session: Session) -> Cine:
    cine = Cine(nombre="Cines Unidos Líder", ciudad="Caracas", activo=True)
    db_session.add(cine)
    db_session.commit()
    db_session.refresh(cine)
    return cine


@pytest.fixture()
def sala_base(db_session: Session, cine_base: Cine) -> Sala:
    sala = Sala(cine_id=cine_base.id, nombre="Sala 1", capacidad=200, activa=True)
    db_session.add(sala)
    db_session.commit()
    db_session.refresh(sala)
    return sala


@pytest.fixture()
def empleado_acomodador(db_session: Session) -> Empleado:
    emp = Empleado(
        nombre="Ana Rojas",
        email="arojas@cinesunidos.com",
        rol=RolEmpleado.ACOMODADOR,
        password_hash=hash_password("Acomodador123!"),
        activo=True,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


@pytest.fixture()
def empleado_inactivo(db_session: Session) -> Empleado:
    emp = Empleado(
        nombre="Luis Inactivo",
        email="linactivo@cinesunidos.com",
        rol=RolEmpleado.ACOMODADOR,
        password_hash=hash_password("Inactivo123!"),
        activo=False,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


@pytest.fixture()
def empleado_sistema(db_session: Session) -> Empleado:
    emp = Empleado(
        nombre="Superusuario Test",
        email="sistema.test@cines.local",
        rol=RolEmpleado.SISTEMA,
        password_hash=hash_password("Sistema123!"),
        activo=True,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


@pytest.fixture()
def sistema_client(
    db_session: Session,
    empleado_sistema: Empleado,
) -> Generator[TestClient, None, None]:
    """TestClient autenticado como Superusuario (rol sistema)."""

    def override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    token = create_access_token(
        subject=str(empleado_sistema.id),
        rol=empleado_sistema.rol.value,
    )
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app, headers={"Authorization": f"Bearer {token}"}) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture()
def empleado_tecnico(db_session: Session) -> Empleado:
    emp = Empleado(
        nombre="Carlos Técnico",
        email="ctecnico@cinesunidos.com",
        rol=RolEmpleado.TECNICO,
        password_hash=hash_password("Tecnico123!"),
        activo=True,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp
