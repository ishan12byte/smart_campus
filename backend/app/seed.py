from app.database import SessionLocal
from app.models.department import Department
from app.models.role import Role
from app.models.user import User
from app.security import hash_password


def seed_data():
    db = SessionLocal()

    try:
        # Seed roles
        roles = [
            "STUDENT",
            "STAFF",
            "DEPARTMENT_HEAD",
            "SUPER_ADMIN",
        ]

        for role_name in roles:
            existing_role = db.query(Role).filter(
                Role.name == role_name
            ).first()

            if not existing_role:
                db.add(Role(name=role_name))

        # Seed departments
        departments = [
            ("EXAMINATION", "Examination"),
            ("ACADEMIC_ADMIN", "Academic Administration"),
            ("MAINTENANCE", "Maintenance"),
            ("SANITATION", "Sanitation"),
            ("IT", "Information Technology"),
            ("SECURITY", "Security"),
            ("ADMINISTRATION", "Administration"),
        ]

        for department_code, department_name in departments:
            existing_department = db.query(Department).filter(
                Department.code == department_code
            ).first()

            if not existing_department:
                db.add(
                    Department(
                        code=department_code,
                        name=department_name,
                    )
                )

        db.flush()

        role_map = {r.name: r for r in db.query(Role).all()}
        dept_map = {d.code: d for d in db.query(Department).all()}

        demo_users = [
            ("Campus Student", "student@campus.edu", "STUDENT", "IT"),
            ("Maintenance Staff", "staff@campus.edu", "STAFF", "MAINTENANCE"),
            ("IT Support Staff", "it.staff@campus.edu", "STAFF", "IT"),
            ("Examination Staff", "exam.staff@campus.edu", "STAFF", "EXAMINATION"),
            ("Security Staff", "security.staff@campus.edu", "STAFF", "SECURITY"),
            ("Sanitation Staff", "sanitation.staff@campus.edu", "STAFF", "SANITATION"),
            ("Academic Admin Staff", "academic.staff@campus.edu", "STAFF", "ACADEMIC_ADMIN"),
            ("Administration Staff", "admin.staff@campus.edu", "STAFF", "ADMINISTRATION"),
            ("Maintenance Head", "head@campus.edu", "DEPARTMENT_HEAD", "MAINTENANCE"),
            ("Examination Head", "exam.head@campus.edu", "DEPARTMENT_HEAD", "EXAMINATION"),
            ("IT Department Head", "it.head@campus.edu", "DEPARTMENT_HEAD", "IT"),
            ("Security Head", "security.head@campus.edu", "DEPARTMENT_HEAD", "SECURITY"),
            ("Sanitation Head", "sanitation.head@campus.edu", "DEPARTMENT_HEAD", "SANITATION"),
            ("Academic Admin Head", "academic.head@campus.edu", "DEPARTMENT_HEAD", "ACADEMIC_ADMIN"),
            ("Administration Head", "admin.head@campus.edu", "DEPARTMENT_HEAD", "ADMINISTRATION"),
            ("Super Admin", "admin@campus.edu", "SUPER_ADMIN", "ADMINISTRATION"),
        ]

        demo_password_hash = hash_password("password123")

        for name, email, role_name, dept_code in demo_users:
            if not db.query(User).filter(User.email == email).first():
                db.add(
                    User(
                        name=name,
                        email=email,
                        password_hash=demo_password_hash,
                        role_id=role_map[role_name].id,
                        department_id=dept_map[dept_code].id,
                        is_active=True,
                    )
                )

        db.commit()

        print("Seed data inserted successfully!")

    except Exception:
        db.rollback()
        raise

    finally:
        db.close()


if __name__ == "__main__":
    seed_data()
