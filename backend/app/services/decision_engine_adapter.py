from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from decision_engine.categories import CATEGORIES
from decision_engine.engine import (
    DecisionInput,
    PriorityInput,
    ResponsibilityInput,
    process_decision,
)
from decision_engine.escalation import (
    calculate_sla_violation,
    determine_escalation,
)
from decision_engine.models import Incident as EngineIncident
from decision_engine.models import Report
from decision_engine.workload import Resource

from app.models.department import Department
from app.models.role import Role
from app.models.user import User
from app.models.incident import Incident, IncidentReport
from app.models.notification import Notification


ACTIVE_STATUSES = {
    "REPORTED",
    "ACKNOWLEDGED",
    "UNDER_REVIEW",
    "ASSIGNED",
    "IN_PROGRESS",
    "REOPENED",
    "VERIFICATION_PENDING",
}

TERMINAL_STATUSES = {
    "RESOLVED",
    "VERIFIED",
    "CLOSED",
}

ESCALATION_RANK = {
    "NONE": 0,
    "DEPARTMENT_HEAD": 1,
    "SUPER_ADMIN": 2,
}

DEFAULT_CAPACITY_HOURS = 8.0
DEFAULT_REQUIRED_HOURS = 1.0


def to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def normalize_category(category: str) -> str:
    value = category.strip().upper()

    for key, details in CATEGORIES.items():
        if value == key or value == details["name"].strip().upper():
            return key

    raise HTTPException(
        status_code=422,
        detail=f"Unsupported incident category: {category}",
    )


def validate_subcategory(category_key: str, subcategory: str | None) -> str:
    if not subcategory:
        raise HTTPException(
            status_code=422,
            detail="A subcategory is required for Decision Engine processing.",
        )

    value = subcategory.strip().upper()

    allowed = CATEGORIES[category_key]["subcategories"]

    if value not in allowed:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Invalid subcategory '{subcategory}' for "
                f"category '{category_key}'. Allowed values: {allowed}"
            ),
        )

    return value


def get_department(db: Session, category_key: str) -> Department:
    department_name = CATEGORIES[category_key]["name"]
    code_candidates = [category_key]
    if category_key == "ACADEMIC_ADMINISTRATION":
        code_candidates.append("ACADEMIC_ADMIN")

    department = (
        db.query(Department)
        .filter(
            Department.is_active.is_(True),
            (
                func.upper(Department.code).in_(code_candidates)
                | Department.name.ilike(department_name)
            ),
        )
        .first()
    )

    if department is None:
        raise HTTPException(
            status_code=422,
            detail=f"No active department is configured for {department_name}.",
        )

    return department


def build_decision_input(
    db: Session,
    incident_data,
    reporter: User,
) -> tuple[DecisionInput, Department, str, str]:
    category_key = normalize_category(incident_data.category)
    subcategory = validate_subcategory(
        category_key,
        incident_data.subcategory,
    )

    department = get_department(db, category_key)
    now = datetime.now(timezone.utc)

    # Load existing incidents for recurrence matching.
    existing_incidents = (
        db.query(Incident)
        .filter(Incident.status.in_(ACTIVE_STATUSES))
        .all()
    )

    existing_reports = (
        db.query(IncidentReport)
        .filter(
            IncidentReport.incident_id.in_(
                [item.id for item in existing_incidents]
            )
        )
        .all()
        if existing_incidents
        else []
    )

    report_ids_by_incident = {}

    for item in existing_reports:
        report_ids_by_incident.setdefault(
            item.incident_id, []
        ).append(item.id)

    engine_incidents = []

    for item in existing_incidents:
        # Ignore legacy or placeholder records that do not use
        # categories supported by the Decision Engine.
        try:
            existing_category = normalize_category(item.category)
            existing_subcategory = validate_subcategory(
                existing_category,
                item.subcategory,
            )
        except HTTPException:
            continue

        started_at = to_utc(item.started_at or item.created_at) or now
        resolved_at = to_utc(item.resolved_at)
        verified_at = to_utc(item.verified_at)
        if resolved_at is not None and resolved_at < started_at:
            resolved_at = started_at
        if verified_at is not None:
            if resolved_at is None:
                resolved_at = started_at
            if verified_at < resolved_at:
                verified_at = resolved_at

        engine_incidents.append(
            EngineIncident(
                id=item.id,
                category=existing_category,
                subcategory=existing_subcategory,
                location=item.location,
                started_at=started_at,
                status=item.status,
                report_ids=report_ids_by_incident.get(item.id, []),
                resolved_at=resolved_at,
                verified_at=verified_at,
                reopened_count=item.reopened_count,
                session_id=item.session_id,
                service_cycle_id=item.service_cycle_id,
            )
        )

    # Build workload resources for active staff in this department.
    staff_members = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(
            User.department_id == department.id,
            User.is_active.is_(True),
            Role.name == "STAFF",
        )
        .all()
    )

    resources = []

    for staff in staff_members:
        active_assignment_count = (
            db.query(Incident)
            .filter(
                Incident.assigned_to_id == staff.id,
                Incident.status.in_(ACTIVE_STATUSES),
            )
            .count()
        )

        resources.append(
            Resource(
                id=staff.id,
                name=staff.name,
                department=category_key,
                capacity_hours=DEFAULT_CAPACITY_HOURS,
                assigned_hours=(
                    active_assignment_count * DEFAULT_REQUIRED_HOURS
                ),
            )
        )

    # Positive temporary IDs: compatible with hardened Decision Engine validation;
    # the database generates the real IDs when persisting.
    temp_report_id = max((item.id for item in existing_reports), default=0) + 1
    temp_incident_id = max((item.id for item in existing_incidents), default=0) + 1

    engine_report = Report(
        id=temp_report_id,
        description=incident_data.description,
        category=category_key,
        subcategory=subcategory,
        location=incident_data.location,
        reported_at=now,
        reporter_id=reporter.id,
        session_id=incident_data.session_id,
        service_cycle_id=incident_data.service_cycle_id,
    )

    raw_incident_type = (
        incident_data.incident_type.strip().upper()
        if isinstance(incident_data.incident_type, str) and incident_data.incident_type.strip()
        else None
    )
    incident_type_aliases = {
        "MEDICAL": "MEDICAL_EMERGENCY",
        "VIOLENCE": "IMMEDIATE_SECURITY_THREAT",
    }
    normalized_incident_type = (
        incident_type_aliases.get(raw_incident_type, raw_incident_type)
        if raw_incident_type is not None
        else None
    )

    decision_input = DecisionInput(
        report=engine_report,
        incidents=engine_incidents,
        resources=resources,
        new_incident_id=temp_incident_id,
        priority=PriorityInput(
            impact=incident_data.impact,
            urgency=incident_data.urgency,
            safety=incident_data.safety,
            deadline=incident_data.deadline,
            recurrence=incident_data.recurrence,
            incident_type=normalized_incident_type,
        ),
        responsibility=ResponsibilityInput(
            evidence_available=incident_data.evidence_available,
        ),
        required_hours=DEFAULT_REQUIRED_HOURS,
        sla_deadline=to_utc(incident_data.sla_deadline),
        reference_time=now,
    )

    return decision_input, department, category_key, subcategory


def run_decision_engine(
    db: Session,
    incident_data,
    reporter: User,
):
    decision_input, department, category_key, subcategory = build_decision_input(
        db, incident_data, reporter
    )
    result = process_decision(decision_input)
    return result, department, category_key, subcategory


def refresh_incident_escalation(
    db: Session,
    incident: Incident,
    now: datetime | None = None,
    create_notification: bool = True,
    clear_unassignment_escalation: bool = False,
) -> tuple[bool, bool]:
    """
    Evaluate SLA violation and reopen escalation on an existing incident.
    Only upgrades escalation level (never silently downgrades a higher level),
    except when clearing a resolved unassignment-only escalation during explicit staff assignment.
    Returns (escalation_changed, sla_violated).
    """
    ref_time = to_utc(now) or datetime.now(timezone.utc)
    sla_deadline = to_utc(incident.sla_deadline)
    resolved_at = to_utc(incident.resolved_at)

    # Check SLA violation for active incidents (or against resolved_at if resolved).
    if incident.status in TERMINAL_STATUSES:
        sla_violated = (
            calculate_sla_violation(
                sla_deadline=sla_deadline,
                resolved_at=resolved_at or ref_time,
                reference_time=ref_time,
            )
            if sla_deadline is not None
            else False
        )
    else:
        sla_violated = calculate_sla_violation(
            sla_deadline=sla_deadline,
            resolved_at=None,
            reference_time=ref_time,
        )

    priority_level = incident.priority_level or "MEDIUM"
    escalation = determine_escalation(
        priority_level=priority_level,
        assignment_successful=incident.assigned_to_id is not None,
        reopened_count=incident.reopened_count,
        sla_violated=sla_violated,
    )

    current_rank = ESCALATION_RANK.get(incident.escalation_level or "NONE", 0)
    new_rank = ESCALATION_RANK.get(escalation.level, 0)

    changed = False
    if (
        clear_unassignment_escalation
        and incident.assigned_to_id is not None
        and incident.escalation_level == "DEPARTMENT_HEAD"
        and incident.escalation_reason == "Incident could not be assigned to an eligible resource."
    ):
        incident.escalation_level = escalation.level
        incident.escalation_reason = escalation.reason
        changed = True
    elif new_rank > current_rank or (
        new_rank == current_rank
        and escalation.level != "NONE"
        and escalation.reason != incident.escalation_reason
        and (sla_violated or incident.reopened_count >= 2)
    ):
        incident.escalation_level = escalation.level
        incident.escalation_reason = escalation.reason
        changed = True

        if create_notification and incident.id is not None:
            db.add(
                Notification(
                    department_id=incident.responsible_department_id,
                    incident_id=incident.id,
                    title=f"Incident #{incident.id} escalated to {escalation.level}",
                    message=f"{incident.title}: {escalation.reason}",
                    notification_type="ESCALATION",
                )
            )

    return changed, sla_violated
