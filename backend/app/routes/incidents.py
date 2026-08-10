from datetime import datetime, timezone
from pathlib import Path
import uuid

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

from decision_engine.categories import CATEGORIES
from decision_engine.engine import process_decision

from app.database import get_db
from app.auth import get_current_user
from app.services.ai_service import (
    authorize_ai_recommendation,
    record_candidate_review_feedback,
    run_and_persist_ai_analysis,
    serialize_ai_recommendation,
)
from app.services.decision_engine_adapter import (
    ACTIVE_STATUSES,
    DEFAULT_CAPACITY_HOURS,
    DEFAULT_REQUIRED_HOURS,
    ESCALATION_RANK,
    TERMINAL_STATUSES,
    build_decision_input,
    refresh_incident_escalation,
)

from app.models.department import Department
from app.models.role import Role
from app.models.user import User
from app.models.incident import (
    AIRecommendationRecord,
    CandidateReviewRecord,
    HumanAuthorizationRecord,
    Incident,
    IncidentActionHistory,
    IncidentEvidence,
    IncidentReport,
)
from app.models.notification import Notification

from app.schemas import (
    CandidateReviewRequest,
    CandidateReviewResponse,
    HumanAuthorizationRequest,
    HumanAuthorizationResponse,
    IncidentActionHistoryResponse,
    IncidentActionRequest,
    IncidentAIDetailResponse,
    IncidentAssignRequest,
    IncidentCreate,
    IncidentEvidenceResponse,
    IncidentReportResponse,
    IncidentResponse,
    IncidentSearchResult,
    StaffWorkloadResponse,
)

from app.rbac import (
    filter_incidents_for_user,
    get_user_role,
    get_visible_incident,
    require_roles,
)

router = APIRouter(
    prefix="/incidents",
    tags=["Incidents"],
)

UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"
MAX_EVIDENCE_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_CONTENT_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
    "image/gif",
}


def _serialize_incidents(
    db: Session,
    incidents: list[Incident],
    current_user_id: int | None = None,
) -> list[dict]:
    if not incidents:
        return []

    dept_ids = {i.responsible_department_id for i in incidents if i.responsible_department_id}
    user_ids = {i.reported_by for i in incidents if i.reported_by}
    incident_ids = [i.id for i in incidents]

    dept_names = (
        dict(
            db.query(Department.id, Department.name)
            .filter(Department.id.in_(dept_ids))
            .all()
        )
        if dept_ids
        else {}
    )
    user_names = (
        dict(
            db.query(User.id, User.name)
            .filter(User.id.in_(user_ids))
            .all()
        )
        if user_ids
        else {}
    )
    evidence_counts = dict(
        db.query(IncidentEvidence.incident_id, func.count(IncidentEvidence.id))
        .filter(IncidentEvidence.incident_id.in_(incident_ids))
        .group_by(IncidentEvidence.incident_id)
        .all()
    )
    report_counts = dict(
        db.query(IncidentReport.incident_id, func.count(IncidentReport.id))
        .filter(IncidentReport.incident_id.in_(incident_ids))
        .group_by(IncidentReport.incident_id)
        .all()
    )
    my_reported_ids = (
        {
            row[0]
            for row in db.query(IncidentReport.incident_id)
            .filter(
                IncidentReport.incident_id.in_(incident_ids),
                IncidentReport.reported_by == current_user_id,
            )
            .all()
        }
        if current_user_id is not None
        else set()
    )

    serialized = []
    for inc in incidents:
        item = IncidentResponse.model_validate(inc).model_dump()
        item["responsible_department_name"] = dept_names.get(inc.responsible_department_id)
        item["reported_by_name"] = user_names.get(inc.reported_by)
        item["is_reported_by_me"] = bool(
            current_user_id is not None
            and (inc.reported_by == current_user_id or inc.id in my_reported_ids)
        )
        item["evidence_count"] = int(evidence_counts.get(inc.id, 0))
        item["report_count"] = max(1, int(report_counts.get(inc.id, 1)))
        serialized.append(item)
    return serialized


def _serialize_incident(
    db: Session,
    incident: Incident,
    current_user_id: int | None = None,
) -> dict:
    return _serialize_incidents(db, [incident], current_user_id=current_user_id)[0]


@router.get("/categories")
def get_categories():
    """Return available categories and subcategories defined in Decision Engine."""
    return CATEGORIES


@router.get("/search", response_model=list[IncidentSearchResult])
def search_campus_incidents(
    q: str = Query(default="", max_length=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Privacy-safe campus-wide incident search so reporters can check for existing
    complaints before creating duplicates. Never exposes reporter or staff PII.
    """
    term = q.strip()
    if len(term) < 2:
        return []

    pattern = f"%{term}%"
    matches = (
        db.query(Incident)
        .filter(
            or_(
                Incident.title.ilike(pattern),
                Incident.category.ilike(pattern),
                Incident.subcategory.ilike(pattern),
                Incident.location.ilike(pattern),
                Incident.description.ilike(pattern),
            )
        )
        .order_by(Incident.created_at.desc(), Incident.id.desc())
        .limit(20)
        .all()
    )

    if not matches:
        return []

    incident_ids = [inc.id for inc in matches]
    report_counts = dict(
        db.query(IncidentReport.incident_id, func.count(IncidentReport.id))
        .filter(IncidentReport.incident_id.in_(incident_ids))
        .group_by(IncidentReport.incident_id)
        .all()
    )

    role_name = get_user_role(current_user, db)
    if role_name == "SUPER_ADMIN":
        own_ids = set(incident_ids)
    else:
        own_ids = {
            row[0]
            for row in db.query(IncidentReport.incident_id)
            .filter(
                IncidentReport.incident_id.in_(incident_ids),
                IncidentReport.reported_by == current_user.id,
            )
            .all()
        }
        own_ids.update(inc.id for inc in matches if inc.reported_by == current_user.id)
        if role_name in ("STAFF", "DEPARTMENT_HEAD"):
            own_ids.update(
                inc.id
                for inc in matches
                if inc.responsible_department_id == current_user.department_id
            )
        if role_name == "STAFF":
            own_ids.update(
                inc.id
                for inc in matches
                if inc.assigned_to_id == current_user.id
            )

    return [
        IncidentSearchResult(
            id=inc.id,
            title=inc.title,
            category=inc.category,
            subcategory=inc.subcategory,
            location=inc.location,
            status=inc.status,
            priority_level=inc.priority_level,
            report_count=max(1, int(report_counts.get(inc.id, 1))),
            created_at=inc.created_at,
            is_own_report=inc.id in own_ids,
        )
        for inc in matches
    ]


@router.get(
    "/staff-workload",
    response_model=list[StaffWorkloadResponse],
)
def get_staff_workload(
    department_id: int | None = Query(default=None),
    current_user: User = Depends(
        require_roles("STAFF", "DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    """
    Return workload statistics for active STAFF members.
    STAFF and DEPARTMENT_HEAD see only their own department.
    SUPER_ADMIN can view all departments or filter by department_id.
    """
    role_name = get_user_role(current_user, db)
    target_dept_id = (
        department_id
        if role_name == "SUPER_ADMIN"
        else current_user.department_id
    )

    query = (
        db.query(User, Department.name)
        .join(Role, User.role_id == Role.id)
        .join(Department, User.department_id == Department.id)
        .filter(
            Role.name == "STAFF",
            User.is_active.is_(True),
        )
    )
    if target_dept_id is not None:
        query = query.filter(User.department_id == target_dept_id)

    staff_rows = query.order_by(Department.name.asc(), User.name.asc()).all()

    results: list[StaffWorkloadResponse] = []
    for staff_user, dept_name in staff_rows:
        active_count = (
            db.query(Incident)
            .filter(
                Incident.assigned_to_id == staff_user.id,
                Incident.status.in_(ACTIVE_STATUSES),
            )
            .count()
        )
        resolved_count = (
            db.query(Incident)
            .filter(
                Incident.assigned_to_id == staff_user.id,
                Incident.status.in_(TERMINAL_STATUSES),
            )
            .count()
        )
        assigned_hours = active_count * DEFAULT_REQUIRED_HOURS
        ratio = round(assigned_hours / DEFAULT_CAPACITY_HOURS, 4)
        results.append(
            StaffWorkloadResponse(
                user_id=staff_user.id,
                name=staff_user.name,
                email=staff_user.email,
                department_id=staff_user.department_id,
                department_name=dept_name,
                active_incidents=active_count,
                resolved_incidents=resolved_count,
                capacity_hours=DEFAULT_CAPACITY_HOURS,
                assigned_hours=assigned_hours,
                utilization_ratio=ratio,
            )
        )

    return results


@router.get(
    "/{incident_id}/history",
    response_model=list[IncidentActionHistoryResponse],
)
def get_incident_history(
    incident_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(
        incident_id,
        current_user,
        db,
    )

    query = db.query(IncidentActionHistory).filter(
        IncidentActionHistory.incident_id == incident.id
    )

    role_name = get_user_role(current_user, db)
    can_view_internal_ai = (
        role_name == "SUPER_ADMIN"
        or incident.responsible_department_id == current_user.department_id
        or (role_name == "STAFF" and incident.assigned_to_id == current_user.id)
    )
    if role_name == "STUDENT" or not can_view_internal_ai:
        query = query.filter(
            ~IncidentActionHistory.action.like("AI_%")
        )

    return query.order_by(IncidentActionHistory.created_at.asc()).all()


@router.post(
    "/{incident_id}/assign",
    response_model=IncidentResponse,
)
def assign_incident_to_staff(
    incident_id: int,
    assign_data: IncidentAssignRequest,
    current_user: User = Depends(
        require_roles("DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    """
    Assign or reassign an incident to an active STAFF member in the responsible department.
    """
    incident = get_visible_incident(incident_id, current_user, db)
    role_name = get_user_role(current_user, db)

    if (
        role_name == "DEPARTMENT_HEAD"
        and incident.responsible_department_id != current_user.department_id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only assign incidents within your own department",
        )

    if incident.status in TERMINAL_STATUSES:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot assign incident while status is '{incident.status}'",
        )

    staff_row = (
        db.query(User, Role.name)
        .join(Role, User.role_id == Role.id)
        .filter(User.id == assign_data.staff_user_id)
        .first()
    )
    if not staff_row:
        raise HTTPException(status_code=404, detail="Staff user not found")

    staff_user, staff_role = staff_row
    if not staff_user.is_active or staff_role != "STAFF":
        raise HTTPException(
            status_code=400,
            detail="Target user must be an active STAFF member",
        )

    if (
        incident.responsible_department_id is not None
        and staff_user.department_id != incident.responsible_department_id
    ):
        raise HTTPException(
            status_code=400,
            detail="Staff member does not belong to the incident's responsible department",
        )

    previous_status = incident.status
    previous_assignee_id = incident.assigned_to_id
    incident.assigned_to_id = staff_user.id
    incident.assigned_resource_name = staff_user.name
    if incident.responsible_department_id is None:
        incident.responsible_department_id = staff_user.department_id

    refresh_incident_escalation(
        db,
        incident,
        create_notification=False,
        clear_unassignment_escalation=True,
    )

    clean_note = (assign_data.note or "").strip() or f"Assigned to {staff_user.name}"
    history = IncidentActionHistory(
        incident_id=incident.id,
        actor_user_id=current_user.id,
        action="ASSIGN",
        previous_status=previous_status,
        new_status=incident.status,
        note=clean_note,
    )
    db.add(history)
    if previous_assignee_id != staff_user.id:
        db.add(
            Notification(
                user_id=staff_user.id,
                department_id=staff_user.department_id,
                incident_id=incident.id,
                title=f"Assigned Incident #{incident.id}",
                message=f"{incident.title} at {incident.location} has been assigned to you.",
                notification_type="ASSIGNMENT",
            )
        )

    try:
        db.commit()
        db.refresh(incident)
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(status_code=500, detail="Unable to assign incident")

    return _serialize_incident(db, incident, current_user_id=current_user.id)


@router.post(
    "/{incident_id}/action/{action}",
    response_model=IncidentResponse,
)
def perform_incident_action(
    incident_id: int,
    action: str,
    action_data: IncidentActionRequest = Body(
        default_factory=IncidentActionRequest
    ),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Perform an authorized incident lifecycle action.
    Every successful action creates an audit-history record.
    """

    allowed_transitions = {
        "acknowledge": ("REPORTED", "ACKNOWLEDGED"),
        "start": (("ACKNOWLEDGED", "REOPENED"), "IN_PROGRESS"),
        "resolve": ("IN_PROGRESS", "RESOLVED"),
        "verify": ("RESOLVED", "VERIFIED"),
        "reopen": (("RESOLVED", "VERIFIED"), "REOPENED"),
    }

    if action not in allowed_transitions:
        raise HTTPException(
            status_code=400,
            detail="Unsupported incident action",
        )

    incident = get_visible_incident(
        incident_id,
        current_user,
        db,
    )

    role_name = get_user_role(current_user, db)

    is_admin = role_name == "SUPER_ADMIN"

    is_department_head = (
        role_name == "DEPARTMENT_HEAD"
        and incident.responsible_department_id
        == current_user.department_id
    )

    is_assigned_staff = (
        role_name == "STAFF"
        and incident.assigned_to_id == current_user.id
    )

    is_department_staff = (
        role_name == "STAFF"
        and incident.responsible_department_id
        == current_user.department_id
    )

    is_reporter = (
        (
            incident.reported_by == current_user.id
            or db.query(IncidentReport.id)
            .filter(
                IncidentReport.incident_id == incident.id,
                IncidentReport.reported_by == current_user.id,
            )
            .first()
            is not None
        )
        and not (role_name == "STAFF" and incident.assigned_to_id == current_user.id)
    )

    if action in ("acknowledge", "start", "resolve"):

        staff_can_handle = (
            is_assigned_staff
            or (
                action == "acknowledge"
                and is_department_staff
                and incident.assigned_to_id is None
            )
        )

        if not (
            is_admin
            or is_department_head
            or staff_can_handle
        ):
            raise HTTPException(
                status_code=403,
                detail="You cannot perform this staff action",
            )

    elif action in ("verify", "reopen"):

        if not (
            is_admin
            or is_department_head
            or is_reporter
        ):
            raise HTTPException(
                status_code=403,
                detail="You cannot verify or reopen this incident",
            )

    previous_status = incident.status
    allowed_previous, new_status = allowed_transitions[action]

    if isinstance(allowed_previous, str):
        allowed_previous = (allowed_previous,)

    if previous_status not in allowed_previous:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Cannot perform '{action}' while incident "
                f"status is '{previous_status}'"
            ),
        )

    now = datetime.now(timezone.utc)

    incident.status = new_status

    if action == "acknowledge":
        incident.acknowledged_at = now
        if role_name == "STAFF" and incident.assigned_to_id is None:
            incident.assigned_to_id = current_user.id
            incident.assigned_resource_name = current_user.name

    elif action == "start":
        incident.started_at = now

    elif action == "resolve":
        incident.resolved_at = now
        reporter_ids = {incident.reported_by}
        reporter_ids.update(
            row[0]
            for row in db.query(IncidentReport.reported_by)
            .filter(IncidentReport.incident_id == incident.id)
            .all()
        )
        for rep_id in sorted(uid for uid in reporter_ids if uid is not None):
            db.add(
                Notification(
                    user_id=rep_id,
                    incident_id=incident.id,
                    title=f"Incident #{incident.id} resolved — please verify",
                    message=f"{incident.title} has been marked resolved. Please verify or reopen if the issue persists.",
                    notification_type="RESOLUTION",
                )
            )

    elif action == "verify":
        incident.verified_at = now

    elif action == "reopen":
        incident.reopened_count += 1
        incident.started_at = None
        incident.resolved_at = None
        incident.verified_at = None
        refresh_incident_escalation(db, incident, now=now, create_notification=True)
        db.add(
            Notification(
                user_id=incident.assigned_to_id,
                department_id=incident.responsible_department_id,
                incident_id=incident.id,
                title=f"Incident #{incident.id} reopened",
                message=action_data.note or f"{incident.title} was reopened and needs follow-up.",
                notification_type="REOPEN",
            )
        )

    # Check SLA breach on active transitions as well
    if action in ("acknowledge", "start"):
        refresh_incident_escalation(db, incident, now=now, create_notification=True)

    history = IncidentActionHistory(
        incident_id=incident.id,
        actor_user_id=current_user.id,
        action=action.upper(),
        previous_status=previous_status,
        new_status=new_status,
        note=action_data.note,
    )

    try:
        db.add(history)
        db.commit()
        db.refresh(incident)

    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to update incident lifecycle",
        )

    return _serialize_incident(db, incident, current_user_id=current_user.id)


# ============================================================
# EVIDENCE UPLOAD & RETRIEVAL
# ============================================================

@router.post(
    "/{incident_id}/evidence",
    response_model=IncidentEvidenceResponse,
    status_code=201,
)
async def upload_incident_evidence(
    incident_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)

    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only image files (PNG, JPEG, WEBP, GIF) and PDF documents are allowed.",
        )

    contents = await file.read()
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(contents) > MAX_EVIDENCE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 10 MB limit.")

    original_name = Path(file.filename or "evidence").name
    ext = Path(original_name).suffix.lower() or ".bin"
    stored_name = f"inc_{incident.id}_{uuid.uuid4().hex}{ext}"

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    target_path = UPLOAD_DIR / stored_name
    target_path.write_bytes(contents)

    evidence = IncidentEvidence(
        incident_id=incident.id,
        uploaded_by=current_user.id,
        filename=original_name,
        stored_filename=stored_name,
        content_type=content_type,
        file_size=len(contents),
    )
    incident.evidence_available = True

    try:
        db.add(evidence)
        db.flush()

        # Re-run advisory AI analysis so uploaded IMAGE_EVIDENCE is reflected
        try:
            with db.begin_nested():
                reporter = db.query(User).filter(User.id == incident.reported_by).first() or current_user
                payload = IncidentCreate(
                    title=incident.title,
                    description=incident.description,
                    category=incident.category,
                    subcategory=incident.subcategory,
                    location=incident.location,
                    impact=incident.impact,
                    urgency=incident.urgency,
                    safety=incident.safety,
                    deadline=incident.deadline,
                    recurrence=incident.recurrence,
                    incident_type=incident.incident_type,
                    evidence_available=True,
                    session_id=incident.session_id,
                    service_cycle_id=incident.service_cycle_id,
                    sla_deadline=incident.sla_deadline,
                )
                decision_input, _, _, _ = build_decision_input(db, payload, reporter)
                run_and_persist_ai_analysis(db, incident, decision_input)
        except Exception:
            pass

        db.commit()
        db.refresh(evidence)
    except SQLAlchemyError:
        db.rollback()
        if target_path.exists():
            target_path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Unable to save evidence metadata.")

    return evidence


@router.get(
    "/{incident_id}/evidence",
    response_model=list[IncidentEvidenceResponse],
)
def list_incident_evidence(
    incident_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)
    return (
        db.query(IncidentEvidence)
        .filter(IncidentEvidence.incident_id == incident.id)
        .order_by(IncidentEvidence.created_at.asc())
        .all()
    )


@router.get("/{incident_id}/evidence/{evidence_id}")
def download_incident_evidence(
    incident_id: int,
    evidence_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)
    evidence = (
        db.query(IncidentEvidence)
        .filter(
            IncidentEvidence.id == evidence_id,
            IncidentEvidence.incident_id == incident.id,
        )
        .first()
    )
    if not evidence:
        raise HTTPException(status_code=404, detail="Evidence file not found")

    file_path = UPLOAD_DIR / evidence.stored_filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Evidence file missing on storage")

    return FileResponse(
        path=file_path,
        media_type=evidence.content_type,
        filename=evidence.filename,
    )


# ============================================================
# AI DECISION ADVISORY & HUMAN AUTHORIZATION
# ============================================================

@router.get(
    "/{incident_id}/ai",
    response_model=IncidentAIDetailResponse,
)
def get_incident_ai_details(
    incident_id: int,
    current_user: User = Depends(
        require_roles("STAFF", "DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)
    role_name = get_user_role(current_user, db)
    if (
        role_name == "DEPARTMENT_HEAD"
        and incident.responsible_department_id != current_user.department_id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only view AI details for your department",
        )
    if (
        role_name == "STAFF"
        and incident.responsible_department_id != current_user.department_id
        and incident.assigned_to_id != current_user.id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only view AI details for incidents in your department or assigned to you",
        )

    rec = (
        db.query(AIRecommendationRecord)
        .filter(AIRecommendationRecord.incident_id == incident.id)
        .order_by(AIRecommendationRecord.created_at.desc(), AIRecommendationRecord.id.desc())
        .first()
    )
    auths = (
        db.query(HumanAuthorizationRecord)
        .filter(HumanAuthorizationRecord.incident_id == incident.id)
        .order_by(HumanAuthorizationRecord.created_at.desc())
        .all()
    )
    candidate_reviews = (
        db.query(CandidateReviewRecord)
        .filter(CandidateReviewRecord.incident_id == incident.id)
        .order_by(CandidateReviewRecord.created_at.desc())
        .all()
    )

    return IncidentAIDetailResponse(
        recommendation=serialize_ai_recommendation(rec) if rec else None,
        authorizations=auths,
        candidate_reviews=candidate_reviews,
    )


@router.post(
    "/{incident_id}/ai/analyze",
    response_model=IncidentAIDetailResponse,
)
def run_incident_ai_analysis(
    incident_id: int,
    current_user: User = Depends(
        require_roles("DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)
    role_name = get_user_role(current_user, db)
    if (
        role_name == "DEPARTMENT_HEAD"
        and incident.responsible_department_id != current_user.department_id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only run AI analysis for your department",
        )
    reporter = db.query(User).filter(User.id == incident.reported_by).first() or current_user

    payload = IncidentCreate(
        title=incident.title,
        description=incident.description,
        category=incident.category,
        subcategory=incident.subcategory,
        location=incident.location,
        impact=incident.impact,
        urgency=incident.urgency,
        safety=incident.safety,
        deadline=incident.deadline,
        recurrence=incident.recurrence,
        incident_type=incident.incident_type,
        evidence_available=incident.evidence_available,
        session_id=incident.session_id,
        service_cycle_id=incident.service_cycle_id,
        sla_deadline=incident.sla_deadline,
    )
    decision_input, _, _, _ = build_decision_input(db, payload, reporter)
    rec = run_and_persist_ai_analysis(db, incident, decision_input)

    try:
        db.commit()
        db.refresh(rec)
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(status_code=500, detail="Unable to persist AI analysis")

    auths = (
        db.query(HumanAuthorizationRecord)
        .filter(HumanAuthorizationRecord.incident_id == incident.id)
        .order_by(HumanAuthorizationRecord.created_at.desc())
        .all()
    )
    candidate_reviews = (
        db.query(CandidateReviewRecord)
        .filter(CandidateReviewRecord.incident_id == incident.id)
        .order_by(CandidateReviewRecord.created_at.desc())
        .all()
    )
    return IncidentAIDetailResponse(
        recommendation=serialize_ai_recommendation(rec),
        authorizations=auths,
        candidate_reviews=candidate_reviews,
    )


@router.post(
    "/{incident_id}/ai/candidates/review",
    response_model=CandidateReviewResponse,
)
def review_incident_ai_candidate(
    incident_id: int,
    review_req: CandidateReviewRequest,
    current_user: User = Depends(
        require_roles("DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)
    role_name = get_user_role(current_user, db)
    if (
        role_name == "DEPARTMENT_HEAD"
        and incident.responsible_department_id != current_user.department_id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only review AI candidates for your department",
        )

    candidate = (
        db.query(Incident)
        .filter(Incident.id == review_req.candidate_incident_id)
        .first()
    )
    if not candidate:
        raise HTTPException(status_code=404, detail="Candidate incident not found")

    rec = (
        db.query(AIRecommendationRecord)
        .filter(AIRecommendationRecord.incident_id == incident.id)
        .order_by(AIRecommendationRecord.created_at.desc(), AIRecommendationRecord.id.desc())
        .first()
    )

    try:
        record = record_candidate_review_feedback(
            db=db,
            incident=incident,
            candidate_incident_id=candidate.id,
            recommendation_record=rec,
            reviewer=current_user,
            outcome=review_req.outcome,
            note=review_req.note,
        )
        db.commit()
        db.refresh(record)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc))
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(status_code=500, detail="Unable to record candidate review")

    return record


@router.post(
    "/{incident_id}/ai/authorize",
    response_model=HumanAuthorizationResponse,
)
def authorize_incident_ai(
    incident_id: int,
    auth_req: HumanAuthorizationRequest,
    current_user: User = Depends(
        require_roles("DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(incident_id, current_user, db)
    role_name = get_user_role(current_user, db)

    if (
        role_name == "DEPARTMENT_HEAD"
        and incident.responsible_department_id != current_user.department_id
    ):
        raise HTTPException(
            status_code=403,
            detail="You can only authorize AI recommendations for your department",
        )

    rec = (
        db.query(AIRecommendationRecord)
        .filter(AIRecommendationRecord.incident_id == incident.id)
        .order_by(AIRecommendationRecord.created_at.desc(), AIRecommendationRecord.id.desc())
        .first()
    )
    if not rec:
        raise HTTPException(
            status_code=404,
            detail="No AI recommendation exists for this incident yet",
        )

    try:
        auth_record = authorize_ai_recommendation(
            db=db,
            incident=incident,
            recommendation_record=rec,
            reviewer=current_user,
            reviewer_role=role_name,
            decision=auth_req.decision,
            amended_action=auth_req.amended_action,
            note=auth_req.note,
        )
        db.commit()
        db.refresh(auth_record)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc))
    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(status_code=500, detail="Unable to record human authorization")

    return auth_record


# ============================================================
# CREATE INCIDENT
# ============================================================

@router.post(
    "",
    response_model=IncidentResponse,
    status_code=201,
)
def create_incident(
    incident_data: IncidentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Process a submission through the Decision Engine and advisory AI layer.

    A recurring submission is attached to its existing incident.
    A new issue creates a new incident.
    Every submission is preserved as an individual report.
    """

    try:
        decision_input, department, category_key, subcategory = (
            build_decision_input(db, incident_data, current_user)
        )
        result = process_decision(decision_input)

        # Find the existing database incident if recurrence was detected.
        if result.is_new_incident:
            incident = Incident(
                title=incident_data.title,
                description=incident_data.description,
                category=category_key,
                subcategory=subcategory,
                location=incident_data.location,
                reported_by=current_user.id,
                impact=incident_data.impact,
                urgency=incident_data.urgency,
                safety=incident_data.safety,
                deadline=incident_data.deadline,
                recurrence=incident_data.recurrence,
                incident_type=incident_data.incident_type,
                evidence_available=incident_data.evidence_available,
                session_id=incident_data.session_id,
                service_cycle_id=incident_data.service_cycle_id,
                sla_deadline=incident_data.sla_deadline,
                status="REPORTED",
            )
            db.add(incident)
            db.flush()
        else:
            incident = (
                db.query(Incident)
                .filter(Incident.id == result.incident.id)
                .with_for_update()
                .first()
            )

            if incident is None:
                raise HTTPException(
                    status_code=409,
                    detail="The matching incident no longer exists. Please retry.",
                )

        # Save the Decision Engine outputs on the main incident.
        # On recurring matches, protect higher priority, existing SLA, and higher escalation.
        incident.responsible_department_id = department.id
        if result.is_new_incident:
            incident.priority_score = result.priority["score"]
            incident.priority_level = result.priority["level"]
            incident.responsibility_status = result.responsibility["status"]
        else:
            new_score = float(result.priority["score"] or 0.0)
            old_score = float(incident.priority_score or 0.0)
            if incident.priority_level != "CRITICAL" and (
                result.priority["level"] == "CRITICAL" or new_score > old_score
            ):
                incident.priority_score = result.priority["score"]
                incident.priority_level = result.priority["level"]
            if not incident.responsibility_status:
                incident.responsibility_status = result.responsibility["status"]
            if incident.sla_deadline is None and incident_data.sla_deadline is not None:
                incident.sla_deadline = incident_data.sla_deadline

        resource = result.assignment.resource

        # Preserve the existing assignee for recurring incidents.
        newly_assigned = False
        if incident.assigned_to_id is None and resource:
            incident.assigned_to_id = resource.id
            incident.assigned_resource_name = resource.name
            newly_assigned = True

        if result.is_new_incident:
            incident.escalation_level = result.escalation.level
            incident.escalation_reason = result.escalation.reason
        else:
            old_rank = ESCALATION_RANK.get(incident.escalation_level or "NONE", 0)
            new_rank = ESCALATION_RANK.get(result.escalation.level, 0)
            if new_rank > old_rank:
                incident.escalation_level = result.escalation.level
                incident.escalation_reason = result.escalation.reason
            refresh_incident_escalation(db, incident, create_notification=False)

        # Preserve every individual submission.
        report = IncidentReport(
            incident_id=incident.id,
            reported_by=current_user.id,
            title=incident_data.title,
            description=incident_data.description,
            category=category_key,
            subcategory=subcategory,
            location=incident_data.location,
            impact=incident_data.impact,
            urgency=incident_data.urgency,
            safety=incident_data.safety,
            deadline=incident_data.deadline,
            recurrence=incident_data.recurrence,
            incident_type=incident_data.incident_type,
            evidence_available=incident_data.evidence_available,
            session_id=incident_data.session_id,
            service_cycle_id=incident_data.service_cycle_id,
        )
        db.add(report)
        db.flush()

        # Run advisory AI orchestration non-destructively (never mutates deterministic fields)
        try:
            with db.begin_nested():
                run_and_persist_ai_analysis(db, incident, decision_input)
        except Exception:
            # Advisory AI failure must never block incident creation
            pass

        # Create notifications for assigned staff and escalations
        if incident.assigned_to_id is not None and newly_assigned:
            db.add(
                Notification(
                    user_id=incident.assigned_to_id,
                    department_id=department.id,
                    incident_id=incident.id,
                    title=f"New {incident.priority_level} Incident #{incident.id}",
                    message=f"{incident.title} reported at {incident.location}.",
                    notification_type="ASSIGNMENT",
                )
            )
        if incident.escalation_level != "NONE":
            db.add(
                Notification(
                    department_id=department.id,
                    incident_id=incident.id,
                    title=f"Incident #{incident.id} escalated ({incident.escalation_level})",
                    message=incident.escalation_reason or "Immediate review required.",
                    notification_type="ESCALATION",
                )
            )

        db.commit()
        db.refresh(incident)

        return _serialize_incident(db, incident, current_user_id=current_user.id)

    except HTTPException:
        db.rollback()
        raise

    except SQLAlchemyError:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Incident could not be processed and saved.",
        )


# ============================================================
# GET ALL VISIBLE INCIDENTS
# ============================================================

@router.get(
    "",
    response_model=list[IncidentResponse],
)
def get_incidents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Return incidents according to role and department access.
    Also refreshes SLA breach escalations for active overdue incidents.
    """

    query = db.query(Incident)

    query = filter_incidents_for_user(
        query,
        current_user,
        db,
    )

    incidents = (
        query
        .order_by(
            Incident.created_at.desc(),
            Incident.id.desc(),
        )
        .all()
    )

    now = datetime.now(timezone.utc)
    escalation_updated = False
    for inc in incidents:
        if inc.status not in TERMINAL_STATUSES and inc.sla_deadline is not None:
            changed, _ = refresh_incident_escalation(db, inc, now=now, create_notification=True)
            if changed:
                escalation_updated = True
    if escalation_updated:
        try:
            db.commit()
        except SQLAlchemyError:
            db.rollback()

    return _serialize_incidents(db, incidents, current_user_id=current_user.id)


# ============================================================
# GET REPORT HISTORY FOR ONE INCIDENT
# ============================================================

@router.get(
    "/{incident_id}/reports",
    response_model=list[IncidentReportResponse],
)
def get_incident_reports(
    incident_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incident = get_visible_incident(
        incident_id,
        current_user,
        db,
    )

    query = (
        db.query(IncidentReport)
        .filter(IncidentReport.incident_id == incident.id)
    )

    role_name = get_user_role(current_user, db)

    if role_name == "STUDENT" or (
        role_name in ("STAFF", "DEPARTMENT_HEAD")
        and incident.responsible_department_id != current_user.department_id
        and incident.assigned_to_id != current_user.id
    ):
        query = query.filter(
            IncidentReport.reported_by == current_user.id
        )

    return (
        query
        .order_by(IncidentReport.reported_at.asc())
        .all()
    )


# ============================================================
# GET ONE INCIDENT
# ============================================================

@router.get(
    "/{incident_id}",
    response_model=IncidentResponse,
)
def get_incident(
    incident_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Retrieve an individual incident using shared visibility rules.
    """

    incident = get_visible_incident(
        incident_id,
        current_user,
        db,
    )

    if incident.status not in TERMINAL_STATUSES and incident.sla_deadline is not None:
        changed, _ = refresh_incident_escalation(db, incident, create_notification=True)
        if changed:
            try:
                db.commit()
                db.refresh(incident)
            except SQLAlchemyError:
                db.rollback()

    return _serialize_incident(db, incident, current_user_id=current_user.id)
