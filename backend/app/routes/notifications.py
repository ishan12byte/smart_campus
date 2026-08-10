from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.notification import Announcement, Notification
from app.models.user import User
from app.rbac import get_user_role, require_roles
from app.schemas import AnnouncementCreate, AnnouncementResponse, NotificationResponse


router = APIRouter(tags=["Notifications & Announcements"])


@router.get("/notifications", response_model=list[NotificationResponse])
def get_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role_name = get_user_role(current_user, db)

    if role_name == "SUPER_ADMIN":
        return (
            db.query(Notification)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(50)
            .all()
        )

    if role_name in ("STAFF", "DEPARTMENT_HEAD"):
        return (
            db.query(Notification)
            .filter(
                or_(
                    Notification.user_id == current_user.id,
                    (
                        (Notification.user_id.is_(None))
                        & (Notification.department_id == current_user.department_id)
                    ),
                )
            )
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .limit(50)
            .all()
        )

    # STUDENT sees notifications specifically addressed to them
    return (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
        .limit(50)
        .all()
    )


@router.post("/notifications/{notification_id}/read", response_model=NotificationResponse)
def mark_notification_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    notification = (
        db.query(Notification)
        .filter(Notification.id == notification_id)
        .first()
    )
    if not notification:
        raise HTTPException(status_code=404, detail="Notification not found")

    role_name = get_user_role(current_user, db)
    allowed = (
        role_name == "SUPER_ADMIN"
        or notification.user_id == current_user.id
        or (
            role_name in ("STAFF", "DEPARTMENT_HEAD")
            and notification.user_id is None
            and notification.department_id == current_user.department_id
        )
    )
    if not allowed:
        raise HTTPException(status_code=404, detail="Notification not found")

    notification.is_read = True
    db.commit()
    db.refresh(notification)
    return notification


@router.get("/announcements", response_model=list[AnnouncementResponse])
def list_announcements(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    role_name = get_user_role(current_user, db)
    query = db.query(Announcement).filter(Announcement.is_active.is_(True))
    if role_name != "SUPER_ADMIN":
        query = query.filter(
            or_(
                Announcement.target_role.is_(None),
                Announcement.target_role == "",
                Announcement.target_role == role_name,
            )
        )
    return query.order_by(Announcement.created_at.desc(), Announcement.id.desc()).all()


@router.post("/announcements", response_model=AnnouncementResponse, status_code=201)
def create_announcement(
    payload: AnnouncementCreate,
    current_user: User = Depends(require_roles("SUPER_ADMIN")),
    db: Session = Depends(get_db),
):
    announcement = Announcement(
        title=payload.title.strip(),
        message=payload.message.strip(),
        target_role=payload.target_role.strip().upper() if payload.target_role else None,
        created_by=current_user.id,
        is_active=True,
    )
    db.add(announcement)
    db.commit()
    db.refresh(announcement)
    return announcement
