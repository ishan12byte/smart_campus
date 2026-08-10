from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.department import Department
from app.models.role import Role
from app.models.user import User
from app.schemas import UserCreateRequest, UserResponse, UserUpdateRequest
from app.rbac import require_roles
from app.security import hash_password


router = APIRouter(
    prefix="/users",
    tags=["Users"]
)


def _serialize_users(db: Session, users: list[User]) -> list[dict]:
    if not users:
        return []
    roles = dict(db.query(Role.id, Role.name).all())
    departments = dict(db.query(Department.id, Department.name).all())
    result = []
    for u in users:
        data = UserResponse.model_validate(u).model_dump()
        data["role_name"] = roles.get(u.role_id)
        data["department_name"] = departments.get(u.department_id)
        result.append(data)
    return result


@router.get("/", response_model=list[UserResponse])
def get_users(
    current_user: User = Depends(
        require_roles("SUPER_ADMIN")
    ),
    db: Session = Depends(get_db)
):
    users = db.query(User).order_by(User.id.asc()).all()
    return _serialize_users(db, users)


@router.get("/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    current_user: User = Depends(
        require_roles("SUPER_ADMIN")
    ),
    db: Session = Depends(get_db)
):
    user = (
        db.query(User)
        .filter(User.id == user_id)
        .first()
    )

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    return _serialize_users(db, [user])[0]


@router.post("/", response_model=UserResponse, status_code=201)
def create_user(
    user_data: UserCreateRequest,
    current_user: User = Depends(require_roles("SUPER_ADMIN")),
    db: Session = Depends(get_db),
):
    existing = db.query(User).filter(User.email == user_data.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    role = db.query(Role).filter(Role.id == user_data.role_id).first()
    if not role:
        raise HTTPException(status_code=400, detail="Role does not exist")

    dept = db.query(Department).filter(Department.id == user_data.department_id).first()
    if not dept:
        raise HTTPException(status_code=400, detail="Department does not exist")

    new_user = User(
        name=user_data.name,
        email=user_data.email,
        password_hash=hash_password(user_data.password),
        role_id=user_data.role_id,
        department_id=user_data.department_id,
        is_active=user_data.is_active,
    )
    try:
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Unable to create user")

    return _serialize_users(db, [new_user])[0]


@router.patch("/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    user_data: UserUpdateRequest,
    current_user: User = Depends(require_roles("SUPER_ADMIN")),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user_data.name is not None:
        user.name = user_data.name
    if user_data.role_id is not None:
        target_role = db.query(Role).filter(Role.id == user_data.role_id).first()
        if not target_role:
            raise HTTPException(status_code=400, detail="Role does not exist")
        if user.id == current_user.id and target_role.name != "SUPER_ADMIN":
            raise HTTPException(
                status_code=400,
                detail="You cannot remove your own SUPER_ADMIN role",
            )
        user.role_id = user_data.role_id
    if user_data.department_id is not None:
        if not db.query(Department).filter(Department.id == user_data.department_id).first():
            raise HTTPException(status_code=400, detail="Department does not exist")
        user.department_id = user_data.department_id
    if user_data.is_active is not None:
        if user.id == current_user.id and user_data.is_active is False:
            raise HTTPException(
                status_code=400,
                detail="You cannot deactivate your own account",
            )
        user.is_active = user_data.is_active

    db.commit()
    db.refresh(user)
    return _serialize_users(db, [user])[0]
