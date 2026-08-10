from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import math
import re
from typing import Any

from sqlalchemy.orm import Session

from ai.components.context_scorer import ContextAwareScorer
from ai.components.decision_fusion import DecisionRecommendation
from ai.components.decision_validator import ValidationResult
from ai.components.human_review import ReviewDecision
from ai.components.semantic_decision import SemanticDecisionEngine
from ai.evaluation import FeedbackEvaluator
from ai.orchestrator import AIOrchestrationInput, CampusAIOrchestrator
from decision_engine.engine import DecisionInput
from decision_engine.responsibility import RESPONSIBILITY_STATUSES

from app.models.incident import (
    AIRecommendationRecord,
    CandidateReviewRecord,
    HumanAuthorizationRecord,
    Incident,
    IncidentActionHistory,
    IncidentEvidence,
)
from app.models.notification import Notification
from app.models.user import User
from app.services.decision_engine_adapter import refresh_incident_escalation


_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall(str(text or "").lower())


def _tfidf_cosine_scores(query_text: str, candidate_texts: list[str]) -> list[float]:
    docs = [_tokenize(query_text)] + [_tokenize(t) for t in candidate_texts]
    n_docs = len(docs)
    df: Counter[str] = Counter()
    for tokens in docs:
        df.update(set(tokens))

    def vectorize(tokens: list[str]) -> dict[str, float]:
        tf = Counter(tokens)
        total = max(len(tokens), 1)
        vec: dict[str, float] = {}
        for term, count in tf.items():
            idf = math.log((1 + n_docs) / (1 + df[term])) + 1.0
            vec[term] = (count / total) * idf
        return vec

    q_vec = vectorize(docs[0])
    q_norm = math.sqrt(sum(v * v for v in q_vec.values()))
    if q_norm == 0:
        return [0.0] * len(candidate_texts)

    scores: list[float] = []
    for tokens in docs[1:]:
        c_vec = vectorize(tokens)
        c_norm = math.sqrt(sum(v * v for v in c_vec.values()))
        if c_norm == 0:
            scores.append(0.0)
            continue
        dot = sum(val * c_vec.get(term, 0.0) for term, val in q_vec.items())
        score = max(0.0, min(1.0, dot / (q_norm * c_norm)))
        scores.append(score)
    return scores


@dataclass(frozen=True)
class _RankedCandidate:
    incident_id: str
    semantic_score: float
    context_score: float
    category_match: float
    subcategory_match: float
    location_match: float
    service_cycle_match: float
    location_conflict: bool
    decision: str
    reason: str


@dataclass(frozen=True)
class _RecurringCandidate:
    incident_id: str
    semantic_score: float
    context_score: float
    location_conflict: bool
    category_match: bool
    subcategory_match: bool
    service_cycle_match: bool


@dataclass(frozen=True)
class _SemanticRecurrenceResult:
    incident_id: str
    status: str
    occurrence_count: int
    matching_incident_ids: tuple[str, ...]
    candidates: tuple[_RecurringCandidate, ...]
    reason: str


class _LightweightCandidateRanker:
    """Pure-Python TF-IDF + ContextAwareScorer fallback when ML embeddings are absent."""

    def __init__(self, top_k: int = 5):
        self.top_k = top_k
        self.context_scorer = ContextAwareScorer()
        self.decision_engine = SemanticDecisionEngine(
            review_threshold=0.35,
            duplicate_threshold=0.55,
        )

    def rank(
        self,
        query_incident: dict[str, Any],
        historical_incidents: list[dict[str, Any]],
    ) -> list[_RankedCandidate]:
        query_id = str(query_incident.get("incident_id"))
        candidates = [
            item
            for item in historical_incidents
            if str(item.get("incident_id")) != query_id
            and str(item.get("description", "")).strip()
        ]
        if not candidates:
            return []

        scores = _tfidf_cosine_scores(
            str(query_incident.get("description", "")),
            [str(item.get("description", "")) for item in candidates],
        )

        ranked: list[_RankedCandidate] = []
        for candidate, sem_score in zip(candidates, scores):
            ctx = self.context_scorer.score(query_incident, candidate, sem_score)
            sem_decision = self.decision_engine.decide(ctx.final_score)
            decision = sem_decision.decision
            reason = sem_decision.reason
            if decision == SemanticDecisionEngine.LIKELY_DUPLICATE and ctx.location_conflict:
                decision = SemanticDecisionEngine.REVIEW
                reason = (
                    "High similarity across different locations; "
                    "routed for human review."
                )
            ranked.append(
                _RankedCandidate(
                    incident_id=str(candidate["incident_id"]),
                    semantic_score=round(ctx.semantic_score, 4),
                    context_score=round(ctx.final_score, 4),
                    category_match=ctx.category_match,
                    subcategory_match=ctx.subcategory_match,
                    location_match=ctx.location_match,
                    service_cycle_match=ctx.service_cycle_match,
                    location_conflict=ctx.location_conflict,
                    decision=decision,
                    reason=reason,
                )
            )

        ranked.sort(key=lambda c: c.context_score, reverse=True)
        return ranked[: self.top_k]


class _LightweightRecurrenceAnalyzer:
    """Pure-Python fallback recurrence analyzer compatible with CampusAIOrchestrator."""

    def __init__(self, minimum_occurrences: int = 3, top_k: int = 10):
        self.minimum_occurrences = minimum_occurrences
        self.top_k = top_k
        self.context_scorer = ContextAwareScorer()

    def analyze(
        self,
        query_incident: dict[str, Any],
        historical_incidents: list[dict[str, Any]],
        time_window_days: int = 30,
    ) -> _SemanticRecurrenceResult:
        query_id = str(query_incident.get("incident_id"))
        q_cat = str(query_incident.get("category", "")).strip().upper()
        cutoff = datetime.now(timezone.utc) - timedelta(days=time_window_days)

        compatible = []
        for item in historical_incidents:
            if str(item.get("incident_id")) == query_id:
                continue
            if str(item.get("category", "")).strip().upper() != q_cat:
                continue
            reported_raw = item.get("reported_at")
            if reported_raw:
                try:
                    dt = datetime.fromisoformat(str(reported_raw).replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    if dt < cutoff:
                        continue
                except ValueError:
                    pass
            compatible.append(item)

        if not compatible:
            return _SemanticRecurrenceResult(
                incident_id=query_id,
                status="NO_RECURRENCE",
                occurrence_count=1,
                matching_incident_ids=(),
                candidates=(),
                reason="No compatible historical incidents within the time window.",
            )

        scores = _tfidf_cosine_scores(
            str(query_incident.get("description", "")),
            [str(item.get("description", "")) for item in compatible],
        )

        matched: list[_RecurringCandidate] = []
        for item, sem_score in zip(compatible, scores):
            ctx = self.context_scorer.score(query_incident, item, sem_score)
            if ctx.final_score >= 0.45:
                matched.append(
                    _RecurringCandidate(
                        incident_id=str(item["incident_id"]),
                        semantic_score=round(ctx.semantic_score, 4),
                        context_score=round(ctx.final_score, 4),
                        location_conflict=ctx.location_conflict,
                        category_match=ctx.category_match == 1.0,
                        subcategory_match=ctx.subcategory_match == 1.0,
                        service_cycle_match=ctx.service_cycle_match == 1.0,
                    )
                )

        matched.sort(key=lambda c: c.context_score, reverse=True)
        matched = matched[: self.top_k]
        occurrence_count = 1 + len(matched)

        if occurrence_count >= self.minimum_occurrences:
            any_conflict = any(c.location_conflict for c in matched)
            status = "REVIEW_RECURRING_PATTERN" if any_conflict else "RECURRENCE_DETECTED"
            reason = (
                f"Detected {occurrence_count} semantically similar {q_cat} incidents "
                f"within {time_window_days} days."
            )
        elif matched:
            status = "REVIEW_RECURRING_PATTERN"
            reason = (
                f"Found {len(matched)} related historical {q_cat} incident(s) "
                "below automatic recurrence threshold; flagged for review."
            )
        else:
            status = "NO_RECURRENCE"
            reason = "No strong semantic recurrence pattern detected."

        return _SemanticRecurrenceResult(
            incident_id=query_id,
            status=status,
            occurrence_count=occurrence_count,
            matching_incident_ids=tuple(c.incident_id for c in matched),
            candidates=tuple(matched),
            reason=reason,
        )


def _create_orchestrator() -> tuple[CampusAIOrchestrator, str]:
    try:
        from ai.components.candidate_ranker import SemanticCandidateRanker
        from ai.components.semantic_recurrence import SemanticRecurrenceAnalyzer

        ranker = SemanticCandidateRanker(top_k=5)
        recurrence_analyzer = SemanticRecurrenceAnalyzer(
            minimum_occurrences=3,
            top_k=10,
        )
        return (
            CampusAIOrchestrator(
                ranker=ranker,
                recurrence_analyzer=recurrence_analyzer,
            ),
            "embedding_orchestrator",
        )
    except Exception:
        return (
            CampusAIOrchestrator(
                ranker=_LightweightCandidateRanker(top_k=5),
                recurrence_analyzer=_LightweightRecurrenceAnalyzer(
                    minimum_occurrences=3,
                    top_k=10,
                ),
            ),
            "tfidf_orchestrator_fallback",
        )


_ORCHESTRATOR_CACHE: tuple[CampusAIOrchestrator, str] | None = None


def get_orchestrator() -> tuple[CampusAIOrchestrator, str]:
    global _ORCHESTRATOR_CACHE
    if _ORCHESTRATOR_CACHE is None:
        _ORCHESTRATOR_CACHE = _create_orchestrator()
    return _ORCHESTRATOR_CACHE


def _build_historical_payload(
    db: Session,
    exclude_incident_id: int | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    query = db.query(Incident).order_by(Incident.created_at.desc())
    if exclude_incident_id is not None:
        query = query.filter(Incident.id != exclude_incident_id)
    rows = query.limit(limit).all()

    history: list[dict[str, Any]] = []
    for row in rows:
        desc = str(row.description or "").strip()
        if not desc:
            continue
        reported_at = row.created_at or datetime.now(timezone.utc)
        if reported_at.tzinfo is None:
            reported_at = reported_at.replace(tzinfo=timezone.utc)
        history.append(
            {
                "incident_id": str(row.id),
                "description": desc,
                "category": row.category,
                "subcategory": row.subcategory,
                "location": row.location,
                "reported_at": reported_at.isoformat(),
                "session_id": row.session_id,
                "service_cycle_id": row.service_cycle_id,
            }
        )
    return history


def run_and_persist_ai_analysis(
    db: Session,
    incident: Incident,
    decision_input: DecisionInput,
) -> AIRecommendationRecord:
    orchestrator, model_name = get_orchestrator()
    history = _build_historical_payload(db, exclude_incident_id=incident.id)

    evidence_rows = (
        db.query(IncidentEvidence)
        .filter(IncidentEvidence.incident_id == incident.id)
        .all()
    )
    image_evidence = [
        {
            "description": f"Uploaded evidence file: {ev.filename} ({ev.content_type})",
            "confidence": 0.9,
            "metadata": {"evidence_id": ev.id, "filename": ev.filename},
        }
        for ev in evidence_rows
    ]

    history_rows = (
        db.query(IncidentActionHistory)
        .filter(IncidentActionHistory.incident_id == incident.id)
        .order_by(IncidentActionHistory.created_at.asc())
        .all()
    )
    service_records = [
        {
            "description": (
                f"Lifecycle action {row.action}: {row.previous_status} -> {row.new_status}"
                + (f" ({row.note})" if row.note else "")
            ),
            "confidence": 0.85,
            "metadata": {"history_id": row.id, "action": row.action},
        }
        for row in history_rows
        if row.action in {"ACKNOWLEDGE", "START", "RESOLVE", "VERIFY", "REOPEN", "ASSIGN"}
    ]

    review_rows = (
        db.query(CandidateReviewRecord)
        .filter(CandidateReviewRecord.incident_id == incident.id)
        .order_by(CandidateReviewRecord.created_at.asc())
        .all()
    )
    auth_rows = (
        db.query(HumanAuthorizationRecord)
        .filter(HumanAuthorizationRecord.incident_id == incident.id)
        .order_by(HumanAuthorizationRecord.created_at.asc())
        .all()
    )
    human_feedback = [
        {
            "description": (
                f"Candidate review vs INC-{r.candidate_incident_id}: {r.outcome}"
                + (f" ({r.note})" if r.note else "")
            ),
            "confidence": 0.95,
            "metadata": {"review_id": r.id, "outcome": r.outcome},
        }
        for r in review_rows
    ] + [
        {
            "description": (
                f"Human authorization {a.decision}"
                + (f" ({a.amended_action})" if a.amended_action else "")
                + (f": {a.note}" if a.note else "")
            ),
            "confidence": 0.95,
            "metadata": {"auth_id": a.id, "decision": a.decision},
        }
        for a in auth_rows
    ]

    ai_input = AIOrchestrationInput(
        decision_input=decision_input,
        historical_incidents=history,
        service_records=service_records,
        image_evidence=image_evidence,
        human_feedback=human_feedback,
    )
    trace = orchestrator.run(ai_input)

    candidates_payload = [
        {
            "incident_id": str(c.incident_id),
            "semantic_score": round(float(c.semantic_score), 4),
            "context_score": round(float(c.context_score), 4),
            "location_conflict": bool(c.location_conflict),
            "decision": str(c.decision),
            "reason": str(c.reason),
        }
        for c in trace.ranked_candidates
        if str(c.decision) != "NO_MATCH" or float(c.context_score) >= 0.25
    ]

    recurrence_payload = None
    if trace.recurrence is not None:
        recurrence_payload = {
            "status": str(trace.recurrence.status),
            "occurrence_count": int(trace.recurrence.occurrence_count),
            "matching_incident_ids": [str(x) for x in trace.recurrence.matching_incident_ids],
            "reason": str(trace.recurrence.reason),
        }

    evidence_payload = {
        "status": str(trace.fused_evidence.status),
        "confidence": round(float(trace.fused_evidence.confidence), 4),
        "evidence_count": int(trace.fused_evidence.evidence_count),
        "signals": [str(s) for s in trace.fused_evidence.signals],
        "supporting_evidence": [str(s) for s in trace.fused_evidence.supporting_evidence],
        "limitations": [str(l) for l in trace.fused_evidence.limitations],
        "human_review_required": bool(trace.fused_evidence.human_review_required),
    }

    final_decision_payload = {
        "final_action": str(trace.final_decision.final_action),
        "final_status": str(trace.final_decision.final_status),
        "requires_human_review": bool(trace.validation.human_authorization_required),
        "deterministic_priority": trace.deterministic_decision.priority["level"],
        "deterministic_escalation": trace.deterministic_decision.escalation.level,
    }

    rec_type = "NO_ANOMALY_CONFIRMED"
    if recurrence_payload and recurrence_payload["status"] != "NO_RECURRENCE":
        rec_type = recurrence_payload["status"]
    elif candidates_payload:
        rec_type = "SIMILAR_INCIDENT_FOUND"
    elif trace.recommendation.recommendation != "NO_RECOMMENDATION":
        rec_type = str(trace.recommendation.recommendation)

    validation_status = "APPROVED" if trace.validation.allowed else "REJECTED"
    validation_issues = list(trace.validation.reasons) + list(trace.validation.warnings)

    record = AIRecommendationRecord(
        incident_id=incident.id,
        model_name=model_name,
        model_version=orchestrator.orchestrator_version,
        recommendation_type=rec_type,
        recommended_action=str(trace.recommendation.recommendation),
        confidence=round(float(trace.recommendation.confidence), 4),
        reason=str(trace.recommendation.reason),
        validation_status=validation_status,
        validation_issues_json=json.dumps(validation_issues),
        candidates_json=json.dumps(candidates_payload),
        recurrence_json=json.dumps(recurrence_payload) if recurrence_payload else None,
        evidence_json=json.dumps(evidence_payload),
        final_decision_json=json.dumps(final_decision_payload),
        authorization_status="PENDING",
    )
    db.add(record)
    db.flush()
    return record


def serialize_ai_recommendation(record: AIRecommendationRecord) -> dict[str, Any]:
    return {
        "id": record.id,
        "incident_id": record.incident_id,
        "model_name": record.model_name,
        "model_version": record.model_version,
        "recommendation_type": record.recommendation_type,
        "recommended_action": record.recommended_action,
        "confidence": record.confidence,
        "reason": record.reason,
        "validation_status": record.validation_status,
        "validation_issues": json.loads(record.validation_issues_json or "[]"),
        "candidates": json.loads(record.candidates_json or "[]"),
        "recurrence": json.loads(record.recurrence_json) if record.recurrence_json else None,
        "evidence": json.loads(record.evidence_json) if record.evidence_json else None,
        "final_decision": json.loads(record.final_decision_json) if record.final_decision_json else None,
        "authorization_status": record.authorization_status,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


def authorize_ai_recommendation(
    db: Session,
    incident: Incident,
    recommendation_record: AIRecommendationRecord,
    reviewer: User,
    reviewer_role: str,
    decision: str,
    amended_action: str | None = None,
    note: str | None = None,
) -> HumanAuthorizationRecord:
    orchestrator, _ = get_orchestrator()

    action_map = {
        "CONFIRMED": "APPROVE",
        "REJECTED": "REJECT",
        "AMENDED": "MODIFY",
        "DEFERRED": "DEFER",
    }
    gateway_action = action_map[decision]

    evidence_data = (
        json.loads(recommendation_record.evidence_json)
        if recommendation_record.evidence_json
        else {}
    )
    ai_rec = DecisionRecommendation(
        incident_id=str(incident.id),
        recommendation=recommendation_record.recommended_action,
        confidence=recommendation_record.confidence,
        reason=recommendation_record.reason,
        evidence_signals=tuple(evidence_data.get("signals", ())),
        supporting_evidence=tuple(evidence_data.get("supporting_evidence", ())),
        limitations=tuple(evidence_data.get("limitations", ())),
        human_review_required=True,
        deterministic_priority=incident.priority_level or "MEDIUM",
        deterministic_responsibility=incident.responsibility_status or "PENDING_REVIEW",
        deterministic_department=incident.category,
        deterministic_escalation=incident.escalation_level or "NONE",
    )
    reasons = tuple(json.loads(recommendation_record.validation_issues_json or "[]"))
    allowed = recommendation_record.validation_status == "APPROVED"
    ai_val = ValidationResult(
        incident_id=str(incident.id),
        recommendation=recommendation_record.recommended_action,
        allowed=allowed,
        confidence=recommendation_record.confidence,
        reasons=reasons,
        warnings=(),
        human_authorization_required=True,
        priority_protected=True,
        responsibility_protected=True,
        escalation_protected=True,
    )

    modified_fields = (
        {"amended_action": amended_action or "HUMAN_OVERRIDE"}
        if decision == "AMENDED"
        else None
    )
    gateway_auth = orchestrator.human_authorization.authorize(
        recommendation=ai_rec,
        validation=ai_val,
        reviewer_id=str(reviewer.id),
        reviewer_role=reviewer_role,
        action=gateway_action,
        reason=(note or f"Human review decision: {decision}").strip(),
        modified_fields=modified_fields,
    )

    recommendation_record.authorization_status = decision

    auth_record = HumanAuthorizationRecord(
        recommendation_id=recommendation_record.id,
        incident_id=incident.id,
        reviewer_user_id=reviewer.id,
        decision=decision,
        amended_action=amended_action,
        note=note or gateway_auth.reason,
    )
    db.add(auth_record)

    # Apply explicit human-authorized amendment if specified
    if decision == "AMENDED" and amended_action:
        normalized = amended_action.strip().upper()
        if normalized in {"ESCALATE_DEPARTMENT_HEAD", "DEPARTMENT_HEAD"}:
            if incident.escalation_level != "SUPER_ADMIN":
                incident.escalation_level = "DEPARTMENT_HEAD"
                incident.escalation_reason = note or "Escalated via human AI review amendment."
        elif normalized in {"ESCALATE_SUPER_ADMIN", "SUPER_ADMIN"}:
            incident.escalation_level = "SUPER_ADMIN"
            incident.escalation_reason = note or "Escalated to Super Admin via human AI review amendment."
        elif normalized.startswith("PRIORITY:"):
            target_prio = normalized.split(":", 1)[1].strip()
            if target_prio in {"LOW", "MEDIUM", "HIGH", "CRITICAL"}:
                if incident.priority_level == "CRITICAL" and target_prio != "CRITICAL":
                    raise ValueError("CRITICAL priority is protected and cannot be downgraded.")
                incident.priority_level = target_prio
                if target_prio == "CRITICAL":
                    refresh_incident_escalation(db, incident, create_notification=False)
        elif normalized.startswith("RESPONSIBILITY:"):
            target_resp = normalized.split(":", 1)[1].strip()
            if target_resp not in RESPONSIBILITY_STATUSES:
                raise ValueError(f"Unsupported responsibility status: {target_resp}")
            incident.responsibility_status = target_resp

    db.add(
        IncidentActionHistory(
            incident_id=incident.id,
            actor_user_id=reviewer.id,
            action=f"AI_REVIEW_{decision}",
            previous_status=incident.status,
            new_status=incident.status,
            note=note or amended_action or f"AI recommendation {decision.lower()}",
        )
    )

    db.add(
        Notification(
            department_id=incident.responsible_department_id,
            incident_id=incident.id,
            title=f"AI Review {decision} on Incident #{incident.id}",
            message=note or f"{reviewer.name} ({reviewer_role}) marked AI recommendation as {decision}.",
            notification_type="AI_AUTHORIZATION",
        )
    )

    db.flush()
    return auth_record


def record_candidate_review_feedback(
    db: Session,
    incident: Incident,
    candidate_incident_id: int,
    recommendation_record: AIRecommendationRecord | None,
    reviewer: User,
    outcome: str,
    note: str | None = None,
) -> CandidateReviewRecord:
    """
    Validate and record a human candidate review decision through HumanReviewService /
    FeedbackStore and persist it in candidate_reviews without silently merging incidents.
    """
    if incident.id == candidate_incident_id:
        raise ValueError("incident_id and candidate_incident_id must be different.")

    ai_decision = "REVIEW"
    ai_score = 0.5
    if recommendation_record is not None:
        try:
            candidates = json.loads(recommendation_record.candidates_json or "[]")
        except Exception:
            candidates = []
        matched = next(
            (c for c in candidates if str(c.get("incident_id")) == str(candidate_incident_id)),
            None,
        )
        if matched:
            ai_decision = str(matched.get("decision") or "REVIEW")
            ai_score = float(matched.get("context_score") or matched.get("semantic_score") or 0.5)

    ai_score = max(0.0, min(1.0, float(ai_score)))

    orchestrator, _ = get_orchestrator()
    feedback = orchestrator.record_candidate_review(
        incident_id=str(incident.id),
        candidate_incident_id=str(candidate_incident_id),
        ai_decision=ai_decision,
        ai_score=ai_score,
        outcome=outcome,
        reviewer_id=str(reviewer.id),
        reviewer_reason=note,
    )

    record = CandidateReviewRecord(
        incident_id=incident.id,
        candidate_incident_id=candidate_incident_id,
        reviewer_user_id=reviewer.id,
        ai_decision=feedback.ai_decision,
        ai_score=feedback.ai_score,
        outcome=feedback.human_outcome,
        note=feedback.reviewer_reason,
    )
    db.add(record)
    db.add(
        IncidentActionHistory(
            incident_id=incident.id,
            actor_user_id=reviewer.id,
            action="AI_CANDIDATE_REVIEW",
            previous_status=incident.status,
            new_status=incident.status,
            note=(
                f"Candidate INC-{str(candidate_incident_id).zfill(3)} marked {outcome}"
                + (f": {note}" if note else "")
            ),
        )
    )
    db.flush()
    return record


def compute_feedback_evaluation(records: list[CandidateReviewRecord]) -> dict[str, Any]:
    decisions = [
        ReviewDecision(
            incident_id=str(r.incident_id),
            candidate_incident_id=str(r.candidate_incident_id),
            ai_decision=r.ai_decision,
            ai_score=float(r.ai_score),
            outcome=r.outcome,
            reviewer_id=str(r.reviewer_user_id),
            reviewer_reason=r.note,
        )
        for r in records
    ]
    eval_result = FeedbackEvaluator().evaluate(decisions)
    return {
        "total_reviews": eval_result.total_records,
        "evaluated_reviews": eval_result.evaluated_records,
        "excluded_related_events": eval_result.excluded_related_events,
        "true_positive": eval_result.true_positive,
        "false_positive": eval_result.false_positive,
        "true_negative": eval_result.true_negative,
        "false_negative": eval_result.false_negative,
        "precision": round(eval_result.precision, 4),
        "recall": round(eval_result.recall, 4),
        "f1": round(eval_result.f1, 4),
        "accuracy": round(eval_result.accuracy, 4),
    }
