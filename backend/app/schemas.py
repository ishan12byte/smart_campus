from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# ============================================================
# AUTHENTICATION SCHEMAS
# ============================================================

class RegisterRequest(BaseModel):
    name: str = Field(min_length=1)
    email: EmailStr
    password: str = Field(min_length=6)
    department_id: int


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


# ============================================================
# INCIDENT INPUT SCHEMA
# Data received from the frontend
# ============================================================

class IncidentCreate(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    # Basic incident details
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    category: str = Field(min_length=1)
    subcategory: str | None = None
    location: str = Field(min_length=1)

    # Decision Engine input fields (1-5)
    impact: int = Field(default=3, ge=1, le=5)
    urgency: int = Field(default=3, ge=1, le=5)
    safety: int = Field(default=3, ge=1, le=5)
    deadline: int = Field(default=3, ge=1, le=5)
    recurrence: int = Field(default=1, ge=1, le=5)

    # Additional incident information
    incident_type: str | None = None
    evidence_available: bool = False

    session_id: str | None = None
    service_cycle_id: str | None = None

    # Actual deadline timestamp, separate from
    # the numeric deadline priority input above.
    sla_deadline: datetime | None = None


# ============================================================
# INCIDENT RESPONSE SCHEMA
# Data returned to the frontend
# ============================================================

class IncidentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int

    # Basic details
    title: str
    description: str
    category: str
    subcategory: str | None
    location: str
    reported_by: int
    reported_by_name: str | None = None
    is_reported_by_me: bool = False
    responsible_department_id: int | None
    responsible_department_name: str | None = None

    # Decision Engine input fields
    impact: int
    urgency: int
    safety: int
    deadline: int
    recurrence: int

    incident_type: str | None
    evidence_available: bool
    evidence_count: int = 0
    report_count: int = 1
    session_id: str | None
    service_cycle_id: str | None

    # Decision Engine output fields
    priority_score: float | None
    priority_level: str | None

    assigned_to_id: int | None
    assigned_resource_name: str | None

    escalation_level: str
    escalation_reason: str | None
    responsibility_status: str | None

    # Lifecycle information
    status: str

    acknowledged_at: datetime | None
    started_at: datetime | None
    resolved_at: datetime | None
    verified_at: datetime | None

    reopened_count: int
    sla_deadline: datetime | None

    created_at: datetime
    updated_at: datetime


class IncidentSearchResult(BaseModel):
    id: int
    title: str
    category: str
    subcategory: str | None
    location: str
    status: str
    priority_level: str | None
    report_count: int = 1
    created_at: datetime
    is_own_report: bool = False


# ============================================================
# INCIDENT REPORT SCHEMAS
# One response for each individual submission
# ============================================================

class IncidentReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    incident_id: int
    reported_by: int

    title: str
    description: str
    category: str
    subcategory: str | None
    location: str

    impact: int
    urgency: int
    safety: int
    deadline: int
    recurrence: int

    incident_type: str | None
    evidence_available: bool

    session_id: str | None
    service_cycle_id: str | None

    reported_at: datetime


# ============================================================
# INCIDENT ACTION & ASSIGNMENT SCHEMAS
# ============================================================

class IncidentActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note: str | None = None


class IncidentAssignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    staff_user_id: int = Field(gt=0)
    note: str | None = None


class IncidentActionHistoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    incident_id: int
    actor_user_id: int

    action: str
    previous_status: str
    new_status: str
    note: str | None

    created_at: datetime


# ============================================================
# EVIDENCE SCHEMAS
# ============================================================

class IncidentEvidenceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    incident_id: int
    uploaded_by: int
    filename: str
    content_type: str
    file_size: int
    created_at: datetime


# ============================================================
# AI & HUMAN AUTHORIZATION SCHEMAS
# ============================================================

class HumanAuthorizationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["CONFIRMED", "REJECTED", "AMENDED", "DEFERRED"]
    amended_action: str | None = None
    note: str | None = None


class HumanAuthorizationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    recommendation_id: int
    incident_id: int
    reviewer_user_id: int
    decision: str
    amended_action: str | None
    note: str | None
    created_at: datetime


class AIRecommendationResponse(BaseModel):
    id: int
    incident_id: int
    model_name: str
    model_version: str
    recommendation_type: str
    recommended_action: str
    confidence: float
    reason: str
    validation_status: str
    validation_issues: list[str]
    candidates: list[dict[str, Any]]
    recurrence: dict[str, Any] | None
    evidence: dict[str, Any] | None
    final_decision: dict[str, Any] | None
    authorization_status: str
    created_at: datetime
    updated_at: datetime


class CandidateReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidate_incident_id: int
    outcome: Literal[
        "CONFIRM_DUPLICATE",
        "RELATED_EVENT",
        "SEPARATE_INCIDENT",
        "FALSE_MATCH",
    ]
    note: str | None = None


class CandidateReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    incident_id: int
    candidate_incident_id: int
    reviewer_user_id: int
    ai_decision: str
    ai_score: float
    outcome: str
    note: str | None
    created_at: datetime


class IncidentAIDetailResponse(BaseModel):
    recommendation: AIRecommendationResponse | None
    authorizations: list[HumanAuthorizationResponse]
    candidate_reviews: list[CandidateReviewResponse] = []


# ============================================================
# STAFF WORKLOAD SCHEMA
# ============================================================

class StaffWorkloadResponse(BaseModel):
    user_id: int
    name: str
    email: EmailStr
    department_id: int
    department_name: str
    active_incidents: int
    resolved_incidents: int
    capacity_hours: float
    assigned_hours: float
    utilization_ratio: float


# ============================================================
# DEPARTMENT SCHEMAS
# ============================================================

class DepartmentCreate(BaseModel):
    code: str
    name: str
    description: str | None = None


class DepartmentUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    description: str | None = None
    is_active: bool | None = None


class DepartmentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name: str
    description: str | None
    is_active: bool

    created_at: datetime
    updated_at: datetime


# ============================================================
# USER SCHEMAS
# ============================================================

class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: EmailStr

    role_id: int
    department_id: int
    is_active: bool
    role_name: str | None = None
    department_name: str | None = None

    created_at: datetime


class UserCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1)
    email: EmailStr
    password: str = Field(min_length=6)
    role_id: int
    department_id: int
    is_active: bool = True


class UserUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1)
    role_id: int | None = None
    department_id: int | None = None
    is_active: bool | None = None


# ============================================================
# NOTIFICATIONS & ANNOUNCEMENTS SCHEMAS
# ============================================================

class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int | None
    department_id: int | None
    incident_id: int | None
    title: str
    message: str
    notification_type: str
    is_read: bool
    created_at: datetime


class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1)
    message: str = Field(min_length=1)
    target_role: str | None = None


class AnnouncementResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    message: str
    target_role: str | None
    created_by: int
    is_active: bool
    created_at: datetime
