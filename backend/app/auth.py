from sqlalchemy.exc import IntegrityError

from app.models.department import Department

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.role import Role
from app.security import hash_password, verify_password
from app.schemas import DepartmentResponse, RegisterRequest, LoginRequest, UserResponse

from app.jwt_utils import create_access_token, decode_access_token


security = HTTPBearer()

router = APIRouter(
    prefix="/auth",
    tags=["Authentication"]
)

def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db)
):
    token = credentials.credentials

    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])

    except (ValueError, KeyError, TypeError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token"
        )

    user = (
        db.query(User)
        .filter(User.id == user_id)
        .first()
    )

    if not user:
        raise HTTPException(
            status_code=401,
            detail="User not found"
        )

    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail="User account is inactive"
        )

    return user



@router.post(
    "/register",
    response_model=UserResponse,
    status_code=201
)
def register(
    user_data: RegisterRequest,
    db: Session = Depends(get_db)
):
    # 1. Check whether email already exists
    existing_user = (
        db.query(User)
        .filter(User.email == user_data.email)
        .first()
    )

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="Email already registered"
        )

    # Check whether department exists and is active
    department = (
        db.query(Department)
        .filter(
            Department.id == user_data.department_id,
            Department.is_active.is_(True)
        )
        .first()
    )

    if not department:
        raise HTTPException(
            status_code=400,
            detail="Department does not exist or is inactive"
        )

    # 2. Find the default STUDENT role
    student_role = (
        db.query(Role)
        .filter(Role.name == "STUDENT")
        .first()
    )

    if not student_role:
        raise HTTPException(
            status_code=500,
            detail="Default registration role is not configured"
        )

    # 3. Hash the password
    hashed_password = hash_password(user_data.password)

    # 4. Create the user with the default STUDENT role
    new_user = User(
        name=user_data.name,
        email=user_data.email,
        password_hash=hashed_password,
        role_id=student_role.id,
        department_id=user_data.department_id
    )

    # 5. Save the user in the database
    try:
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
        return new_user

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Email already registered or invalid registration data"
        )

    except Exception:
        db.rollback()
        raise


@router.post("/login")
def login(
    login_data: LoginRequest,
    db: Session = Depends(get_db)
):
    # Find user by email
    user = (
        db.query(User)
        .filter(User.email == login_data.email)
        .first()
    )

    # Check whether user exists
    if not user:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Verify password
    if not verify_password(
        login_data.password,
        user.password_hash
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Reject inactive accounts
    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail="User account is inactive"
        )

    # Create JWT
    access_token = create_access_token(user.id)

    return {
        "access_token": access_token,
        "token_type": "bearer"
    }


@router.get("/me")
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    role = (
        db.query(Role)
        .filter(Role.id == current_user.role_id)
        .first()
    )
    department = (
        db.query(Department)
        .filter(Department.id == current_user.department_id)
        .first()
    )
    return {
        "id": current_user.id,
        "name": current_user.name,
        "email": current_user.email,
        "role_id": current_user.role_id,
        "role": role.name if role else None,
        "department_id": current_user.department_id,
        "department_name": department.name if department else None,
        "department_code": department.code if department else None,
        "is_active": current_user.is_active
    }


@router.get("/departments", response_model=list[DepartmentResponse])
def get_public_departments(db: Session = Depends(get_db)):
    """Active departments list for student registration."""
    return (
        db.query(Department)
        .filter(Department.is_active.is_(True))
        .order_by(Department.id)
        .all()
    )