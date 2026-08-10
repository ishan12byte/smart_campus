from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models.department import Department
from app.models.incident import AIRecommendationRecord, CandidateReviewRecord, Incident
from app.models.user import User
from app.rbac import filter_incidents_for_user, require_roles
from app.services.ai_service import compute_feedback_evaluation
from app.services.decision_engine_adapter import TERMINAL_STATUSES, to_utc


router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/summary")
def get_analytics_summary(
    days: int = Query(default=30, ge=1, le=365),
    current_user: User = Depends(
        require_roles("STAFF", "DEPARTMENT_HEAD", "SUPER_ADMIN")
    ),
    db: Session = Depends(get_db),
):
    """
    Role-scoped analytics and AI insights summary for dashboards and AnalyticsDashboard.
    """
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=days)

    query = filter_incidents_for_user(
        db.query(Incident),
        current_user,
        db,
        include_own_reported=False,
    )
    all_incidents = query.all()

    scoped_incidents = []
    for inc in all_incidents:
        created = to_utc(inc.created_at) or now
        if created >= cutoff:
            scoped_incidents.append(inc)

    total = len(scoped_incidents)
    resolved = sum(1 for inc in scoped_incidents if inc.status in TERMINAL_STATUSES)
    pending = total - resolved

    overdue = 0
    resolution_hours: list[float] = []
    priority_counts = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0}
    status_counts: dict[str, int] = defaultdict(int)
    category_counts: dict[str, int] = defaultdict(int)
    daily_trends: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "resolved": 0})
    dept_stats: dict[int | None, dict[str, int]] = defaultdict(
        lambda: {"total": 0, "resolved": 0, "pending": 0, "overdue": 0}
    )

    for inc in scoped_incidents:
        status_counts[inc.status] += 1
        category_counts[inc.category] += 1

        prio = (inc.priority_level or "MEDIUM").upper()
        if prio in priority_counts:
            priority_counts[prio] += 1

        created = to_utc(inc.created_at) or now
        day_key = created.date().isoformat()
        daily_trends[day_key]["total"] += 1
        if inc.status in TERMINAL_STATUSES:
            daily_trends[day_key]["resolved"] += 1

        sla = to_utc(inc.sla_deadline)
        is_inc_overdue = (
            inc.status not in TERMINAL_STATUSES
            and sla is not None
            and now > sla
        )
        if is_inc_overdue:
            overdue += 1

        if inc.resolved_at is not None:
            res_at = to_utc(inc.resolved_at)
            if res_at and res_at >= created:
                resolution_hours.append((res_at - created).total_seconds() / 3600.0)

        d_bucket = dept_stats[inc.responsible_department_id]
        d_bucket["total"] += 1
        if inc.status in TERMINAL_STATUSES:
            d_bucket["resolved"] += 1
        else:
            d_bucket["pending"] += 1
        if is_inc_overdue:
            d_bucket["overdue"] += 1

    avg_resolution_hours = (
        round(sum(resolution_hours) / len(resolution_hours), 2)
        if resolution_hours
        else None
    )

    departments = dict(db.query(Department.id, Department.name).all())
    department_breakdown = []
    for dept_id, stats in dept_stats.items():
        rate = round((stats["resolved"] / stats["total"]) * 100, 1) if stats["total"] else 0.0
        department_breakdown.append(
            {
                "department_id": dept_id,
                "department": departments.get(dept_id, "Unassigned"),
                "total": stats["total"],
                "resolved": stats["resolved"],
                "pending": stats["pending"],
                "overdue": stats["overdue"],
                "resolution_rate": rate,
            }
        )
    department_breakdown.sort(key=lambda item: item["total"], reverse=True)

    trends = [
        {"date": day, "total": vals["total"], "resolved": vals["resolved"]}
        for day, vals in sorted(daily_trends.items())
    ]

    # AI Insights aggregated across visible incidents
    visible_ids = [inc.id for inc in scoped_incidents]
    ai_recs = (
        db.query(AIRecommendationRecord)
        .filter(AIRecommendationRecord.incident_id.in_(visible_ids))
        .order_by(AIRecommendationRecord.created_at.desc())
        .all()
        if visible_ids
        else []
    )
    candidate_reviews = (
        db.query(CandidateReviewRecord)
        .filter(CandidateReviewRecord.incident_id.in_(visible_ids))
        .order_by(CandidateReviewRecord.created_at.desc())
        .all()
        if visible_ids
        else []
    )
    ai_evaluation = compute_feedback_evaluation(candidate_reviews)

    pending_ai_reviews = sum(1 for r in ai_recs if r.authorization_status == "PENDING")
    recurrence_signals = sum(
        1 for r in ai_recs if r.recommendation_type in {"RECURRENCE_DETECTED", "REVIEW_RECURRING_PATTERN"}
    )
    duplicate_signals = sum(
        1 for r in ai_recs if r.recommendation_type == "SIMILAR_INCIDENT_FOUND"
    )
    reopened_incidents = [inc for inc in scoped_incidents if inc.reopened_count > 0]
    high_risk_incidents = [
        inc for inc in scoped_incidents
        if (inc.priority_level in {"CRITICAL", "HIGH"} or inc.escalation_level != "NONE")
        and inc.status not in TERMINAL_STATUSES
    ]

    location_counts: dict[str, int] = defaultdict(int)
    for inc in scoped_incidents:
        location_counts[inc.location] += 1
    top_location = (
        max(location_counts.items(), key=lambda kv: kv[1])
        if location_counts
        else None
    )
    top_category = (
        max(category_counts.items(), key=lambda kv: kv[1])
        if category_counts
        else None
    )

    ai_insights = {
        "total_ai_evaluations": len(ai_recs),
        "pending_human_authorizations": pending_ai_reviews,
        "ai_evaluation": ai_evaluation,
        "pattern_detection": {
            "recurrence_signals": recurrence_signals,
            "duplicate_candidates": duplicate_signals,
            "top_category": top_category[0] if top_category else None,
            "top_category_count": top_category[1] if top_category else 0,
            "top_location": top_location[0] if top_location else None,
            "top_location_count": top_location[1] if top_location else 0,
            "summary": (
                f"{recurrence_signals} recurrence pattern(s) and {duplicate_signals} similar-incident signal(s) detected."
                if ai_recs
                else "No recurring patterns recorded in this period."
            ),
        },
        "risk_assessment": {
            "active_high_risk_count": len(high_risk_incidents),
            "overdue_count": overdue,
            "reopened_count": len(reopened_incidents),
            "summary": (
                f"{len(high_risk_incidents)} active high/critical or escalated incident(s), "
                f"{overdue} overdue, and {len(reopened_incidents)} reopened."
            ),
        },
        "smart_recommendations": [
            {
                "incident_id": r.incident_id,
                "recommendation_type": r.recommendation_type,
                "recommended_action": r.recommended_action,
                "confidence": r.confidence,
                "authorization_status": r.authorization_status,
                "reason": r.reason,
            }
            for r in ai_recs[:5]
        ],
    }

    return {
        "days": days,
        "total_incidents": total,
        "resolved_incidents": resolved,
        "pending_incidents": pending,
        "overdue_incidents": overdue,
        "avg_resolution_hours": avg_resolution_hours,
        "resolution_rate": round((resolved / total) * 100, 1) if total else 0.0,
        "priority_distribution": priority_counts,
        "status_distribution": dict(status_counts),
        "category_distribution": dict(category_counts),
        "trends": trends,
        "department_breakdown": department_breakdown,
        "ai_insights": ai_insights,
    }
