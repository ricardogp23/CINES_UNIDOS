from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models.enums import RolEmpleado
from app.repositories.empleado_repository import EmpleadoRepository


def seed_admin() -> None:
    email = "admin@cines.local"
    password_plana = "Admin123!"

    db = SessionLocal()
    try:
        repo = EmpleadoRepository(db)
        existente = repo.get_by_email(email)
        if existente is not None:
            if not existente.password_hash:
                repo.update_password_hash(existente, hash_password(password_plana))
                print(f"Password asignada al gerente existente: {email}")
            else:
                print(f"Gerente inicial ya existe: {email}")
            return

        admin = repo.create(
            nombre="Administrador Cines Unidos",
            email=email,
            rol=RolEmpleado.GERENTE,
            password_hash=hash_password(password_plana),
            activo=True,
        )
        print(f"Gerente inicial creado: id={admin.id}, email={admin.email}, rol={admin.rol.value}")
    finally:
        db.close()


if __name__ == "__main__":
    seed_admin()
