from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.models.incident import Incident


def _create_incident(client, headers, **overrides):
    payload = {
        "title": "Projector flicker in Room 204",
        "description": "Projector in Room 204 flickers and loses HDMI signal during lecture.",
        "category": "IT",
        "subcategory": "PROJECTOR",
        "location": "Room 204",
        "impact": 3,
        "urgency": 3,
        "safety": 1,
        "deadline": 2,
        "recurrence": 1,
        "evidence_available": False,
    }
    payload.update(overrides)
    return client.post("/incidents", headers=headers, json=payload)


def test_public_departments_available_without_auth(client, test_data):
    res = client.get("/auth/departments")
    assert res.status_code == 200
    codes = {d["code"] for d in res.json()}
    assert "IT" in codes
    assert "MAINTENANCE" in codes


def test_ai_recommendation_persisted_and_human_authorized(client, auth_headers):
    student_headers = auth_headers("student")
    head_headers = auth_headers("head")
    admin_headers = auth_headers("admin")

    first = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Sparking outlet in Lab 101",
        description="Power outlet near Lab 101 workbench is sparking intermittently.",
        location="Lab 101",
    )
    assert first.status_code == 201
    inc1_id = first.json()["id"]

    # Second semantically similar incident in another room triggers AI candidate review
    second = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Sparking power socket in Lab 102",
        description="Power outlet near Lab 102 workbench is sparking and smells burnt.",
        location="Lab 102",
    )
    assert second.status_code == 201
    inc2_id = second.json()["id"]

    # Student cannot view internal AI analysis
    student_ai = client.get(f"/incidents/{inc2_id}/ai", headers=student_headers)
    assert student_ai.status_code == 403

    # Department head can view AI analysis
    ai_res = client.get(f"/incidents/{inc2_id}/ai", headers=head_headers)
    assert ai_res.status_code == 200
    ai_data = ai_res.json()
    assert ai_data["recommendation"] is not None
    assert ai_data["recommendation"]["authorization_status"] == "PENDING"
    assert len(ai_data["recommendation"]["candidates"]) >= 1
    assert str(inc1_id) in [c["incident_id"] for c in ai_data["recommendation"]["candidates"]]

    # Staff cannot authorize AI recommendation
    staff_auth = client.post(
        f"/incidents/{inc2_id}/ai/authorize",
        headers=auth_headers("staff"),
        json={"decision": "CONFIRMED", "note": "Staff should not authorize"},
    )
    assert staff_auth.status_code == 403

    # Department head can amend & escalate via human authorization
    auth_res = client.post(
        f"/incidents/{inc2_id}/ai/authorize",
        headers=head_headers,
        json={
            "decision": "AMENDED",
            "amended_action": "ESCALATE_DEPARTMENT_HEAD",
            "note": "Confirmed multi-lab electrical hazard",
        },
    )
    assert auth_res.status_code == 200
    assert auth_res.json()["decision"] == "AMENDED"

    updated_inc = client.get(f"/incidents/{inc2_id}", headers=admin_headers).json()
    assert updated_inc["escalation_level"] == "DEPARTMENT_HEAD"

    ai_after = client.get(f"/incidents/{inc2_id}/ai", headers=head_headers).json()
    assert ai_after["recommendation"]["authorization_status"] == "AMENDED"
    assert len(ai_after["authorizations"]) == 1


def test_reopen_twice_triggers_department_head_escalation(client, auth_headers):
    student_headers = auth_headers("student")
    staff_headers = auth_headers("staff")

    created = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="PLUMBING",
        title="Leaking pipe",
        description="Pipe leaking heavily under sink in Block C.",
        location="Block C Washroom",
        impact=2,
        urgency=2,
        safety=1,
        deadline=1,
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]
    assert created.json()["escalation_level"] == "NONE"

    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=staff_headers).status_code == 200
    for _ in range(2):
        assert client.post(f"/incidents/{inc_id}/action/start", headers=staff_headers).status_code == 200
        assert client.post(f"/incidents/{inc_id}/action/resolve", headers=staff_headers).status_code == 200
        reopen = client.post(
            f"/incidents/{inc_id}/action/reopen",
            headers=student_headers,
            json={"note": "Still leaking"},
        )
        assert reopen.status_code == 200

    final = reopen.json()
    assert final["reopened_count"] == 2
    assert final["escalation_level"] == "DEPARTMENT_HEAD"
    assert "reopened" in final["escalation_reason"].lower()


def test_sla_breach_escalates_on_read_without_datetime_crash(client, auth_headers, db_session):
    student_headers = auth_headers("student")
    past_naive_deadline = (datetime.now(timezone.utc) - timedelta(hours=3)).replace(tzinfo=None)

    created = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="FURNITURE",
        title="Broken door latch",
        description="Door latch jammed in Seminar Hall 2.",
        location="Seminar Hall 2",
        impact=2,
        urgency=2,
        safety=1,
        deadline=1,
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]

    # Simulate an overdue naive SQLite sla_deadline
    inc = db_session.query(Incident).filter(Incident.id == inc_id).first()
    inc.sla_deadline = past_naive_deadline
    inc.escalation_level = "NONE"
    db_session.commit()

    fetched = client.get(f"/incidents/{inc_id}", headers=auth_headers("staff"))
    assert fetched.status_code == 200
    data = fetched.json()
    assert data["escalation_level"] == "DEPARTMENT_HEAD"
    assert "service timeline" in data["escalation_reason"].lower()


def test_staff_assignment_and_workload_endpoints(client, auth_headers, test_data):
    student_headers = auth_headers("student")
    head_headers = auth_headers("head")
    staff_headers = auth_headers("staff")

    created = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Light out in corridor",
        description="Corridor tube light not turning on.",
        location="Block A Corridor",
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]

    workload = client.get("/incidents/staff-workload", headers=staff_headers)
    assert workload.status_code == 200
    rows = workload.json()
    assert len(rows) == 1
    assert rows[0]["user_id"] == test_data["users"]["staff"].id
    assert rows[0]["active_incidents"] == 1

    assign_res = client.post(
        f"/incidents/{inc_id}/assign",
        headers=head_headers,
        json={"staff_user_id": test_data["users"]["staff"].id, "note": "Confirmed assignment"},
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["assigned_to_id"] == test_data["users"]["staff"].id


def test_evidence_upload_and_rbac_download(client, auth_headers):
    student_headers = auth_headers("student")
    other_student_headers = auth_headers("other_student")
    staff_headers = auth_headers("staff")

    created = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Exposed wire",
        description="Exposed wire near stairwell.",
        location="Stairwell 1",
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]

    upload = client.post(
        f"/incidents/{inc_id}/evidence",
        headers=student_headers,
        files={"file": ("photo.png", b"\x89PNG\r\n\x1a\nfake-png", "image/png")},
    )
    assert upload.status_code == 201
    ev_id = upload.json()["id"]
    assert upload.json()["filename"] == "photo.png"

    # Other student cannot download evidence
    forbidden = client.get(
        f"/incidents/{inc_id}/evidence/{ev_id}",
        headers=other_student_headers,
    )
    assert forbidden.status_code == 404

    # Assigned department staff can download evidence
    dl = client.get(
        f"/incidents/{inc_id}/evidence/{ev_id}",
        headers=staff_headers,
    )
    assert dl.status_code == 200
    assert dl.content.startswith(b"\x89PNG")

    # Clean up uploaded file
    upload_dir = Path(__file__).resolve().parents[1] / "uploads"
    for f in upload_dir.glob(f"inc_{inc_id}_*"):
        f.unlink(missing_ok=True)


def test_notifications_announcements_analytics_and_user_admin(client, auth_headers, test_data):
    student_headers = auth_headers("student")
    admin_headers = auth_headers("admin")

    # Create incident to generate notifications & analytics data
    res = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Breaker tripped",
        description="Main breaker keeps tripping in Hostel 1.",
        location="Hostel 1",
    )
    assert res.status_code == 201

    # Notifications for staff
    notifs = client.get("/notifications", headers=auth_headers("staff"))
    assert notifs.status_code == 200
    assert len(notifs.json()) >= 1
    n_id = notifs.json()[0]["id"]
    mark = client.post(f"/notifications/{n_id}/read", headers=auth_headers("staff"))
    assert mark.status_code == 200
    assert mark.json()["is_read"] is True

    # Announcements
    ann = client.post(
        "/announcements",
        headers=admin_headers,
        json={"title": "Scheduled Maintenance", "message": "Power check on Sunday 9 AM"},
    )
    assert ann.status_code == 201
    ann_list = client.get("/announcements", headers=student_headers)
    assert ann_list.status_code == 200
    assert len(ann_list.json()) == 1

    # Analytics summary
    analytics = client.get("/analytics/summary?days=30", headers=admin_headers)
    assert analytics.status_code == 200
    summary = analytics.json()
    assert summary["total_incidents"] == 1
    assert "ai_insights" in summary
    assert summary["ai_insights"]["total_ai_evaluations"] >= 1

    # Super Admin user creation & deactivation
    new_user = client.post(
        "/users/",
        headers=admin_headers,
        json={
            "name": "New IT Staff",
            "email": "new.it@test.com",
            "password": "Password@123",
            "role_id": test_data["roles"]["STAFF"].id,
            "department_id": test_data["departments"]["IT"].id,
        },
    )
    assert new_user.status_code == 201
    uid = new_user.json()["id"]
    assert new_user.json()["role_name"] == "STAFF"

    toggled = client.patch(
        f"/users/{uid}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert toggled.status_code == 200
    assert toggled.json()["is_active"] is False

    # Student must not access operational/AI analytics summary
    student_analytics = client.get("/analytics/summary?days=30", headers=student_headers)
    assert student_analytics.status_code == 403


def test_recurring_submission_protects_critical_priority_and_updates_report_count(
    client, auth_headers
):
    student_headers = auth_headers("student")

    first = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Fire in transformer room",
        description="Smoke and sparks coming from main transformer panel.",
        location="Transformer Block",
        impact=5,
        urgency=5,
        safety=5,
        deadline=5,
        incident_type="FIRE",
    )
    assert first.status_code == 201
    inc_id = first.json()["id"]
    assert first.json()["priority_level"] == "CRITICAL"
    assert first.json()["escalation_level"] == "SUPER_ADMIN"
    assert first.json()["report_count"] == 1

    # Lower-rated duplicate report must not downgrade CRITICAL or SUPER_ADMIN escalation
    second = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Transformer smoke still visible",
        description="Smoke still visible near transformer panel.",
        location="Transformer Block",
        impact=1,
        urgency=1,
        safety=1,
        deadline=1,
        incident_type=None,
    )
    assert second.status_code == 201
    data = second.json()
    assert data["id"] == inc_id
    assert data["priority_level"] == "CRITICAL"
    assert data["escalation_level"] == "SUPER_ADMIN"
    assert data["report_count"] == 2


def test_evidence_refreshes_ai_and_human_amendments_respect_safety_policy(
    client, auth_headers
):
    student_headers = auth_headers("student")
    head_headers = auth_headers("head")

    created = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="PLUMBING",
        title="Broken ceiling pipe",
        description="Water dripping from ceiling pipe in Library Ground Floor.",
        location="Library Ground Floor",
        impact=2,
        urgency=2,
        safety=1,
        deadline=2,
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]

    upload = client.post(
        f"/incidents/{inc_id}/evidence",
        headers=student_headers,
        files={"file": ("leak.png", b"\x89PNG\r\n\x1a\nfake-img", "image/png")},
    )
    assert upload.status_code == 201

    ai_after_upload = client.get(f"/incidents/{inc_id}/ai", headers=head_headers)
    assert ai_after_upload.status_code == 200
    rec_data = ai_after_upload.json()["recommendation"]
    ev = rec_data["evidence"]
    assert ev["evidence_count"] >= 2
    assert ev["status"] == "SUPPORTING_EVIDENCE"
    assert any("Image evidence" in s for s in ev["supporting_evidence"])
    assert rec_data["recommended_action"] == "SUPPORTING_EVIDENCE"

    # Human authorization can assign responsibility status
    resp_auth = client.post(
        f"/incidents/{inc_id}/ai/authorize",
        headers=head_headers,
        json={
            "decision": "AMENDED",
            "amended_action": "RESPONSIBILITY:INFRASTRUCTURE_FAILURE",
            "note": "Verified burst pipe in ceiling",
        },
    )
    assert resp_auth.status_code == 200
    inc_updated = client.get(f"/incidents/{inc_id}", headers=head_headers).json()
    assert inc_updated["responsibility_status"] == "INFRASTRUCTURE_FAILURE"

    # Upgrading priority to CRITICAL via human amendment also escalates to SUPER_ADMIN
    prio_up = client.post(
        f"/incidents/{inc_id}/ai/authorize",
        headers=head_headers,
        json={
            "decision": "AMENDED",
            "amended_action": "PRIORITY:CRITICAL",
            "note": "Ceiling collapse risk",
        },
    )
    assert prio_up.status_code == 200
    inc_crit = client.get(f"/incidents/{inc_id}", headers=head_headers).json()
    assert inc_crit["priority_level"] == "CRITICAL"
    assert inc_crit["escalation_level"] == "SUPER_ADMIN"

    # CRITICAL priority cannot be downgraded via amendment
    prio_down = client.post(
        f"/incidents/{inc_id}/ai/authorize",
        headers=head_headers,
        json={
            "decision": "AMENDED",
            "amended_action": "PRIORITY:LOW",
            "note": "Attempt downgrade",
        },
    )
    assert prio_down.status_code == 422

    # Clean up uploaded file
    upload_dir = Path(__file__).resolve().parents[1] / "uploads"
    for f in upload_dir.glob(f"inc_{inc_id}_*"):
        f.unlink(missing_ok=True)


def test_privacy_safe_campus_search_hides_pii_and_preserves_access_control(
    client, auth_headers
):
    student1 = auth_headers("student")
    student2 = auth_headers("other_student")

    created = _create_incident(
        client,
        student1,
        category="IT",
        subcategory="NETWORK",
        title="Campus WiFi outage in Library Wing B",
        description="WiFi access point offline in Library Wing B.",
        location="Library Wing B",
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]

    # Second student searches campus complaints before reporting
    res = client.get("/incidents/search?q=Library", headers=student2)
    assert res.status_code == 200
    items = res.json()
    assert len(items) == 1
    match = items[0]
    assert match["id"] == inc_id
    assert match["is_own_report"] is False
    # Reporter & staff PII must never be leaked
    assert "reported_by" not in match
    assert "reported_by_name" not in match
    assert "assigned_to_id" not in match
    assert "description" not in match

    # Direct detail fetch for another student's incident remains 404
    detail = client.get(f"/incidents/{inc_id}", headers=student2)
    assert detail.status_code == 404

    # Original student sees is_own_report = True
    own_search = client.get("/incidents/search?q=Library", headers=student1)
    assert own_search.status_code == 200
    assert own_search.json()[0]["is_own_report"] is True


def test_candidate_review_feedback_and_service_record_evidence_and_evaluation(
    client, auth_headers
):
    student_headers = auth_headers("student")
    staff_headers = auth_headers("staff")
    head_headers = auth_headers("head")

    first = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Flickering breaker panel in Block D",
        description="Main electrical breaker panel flickering in Block D corridor.",
        location="Block D Corridor",
    )
    assert first.status_code == 201
    inc1_id = first.json()["id"]

    second = _create_incident(
        client,
        student_headers,
        category="MAINTENANCE",
        subcategory="ELECTRICAL",
        title="Electrical panel buzzing in Block D",
        description="Electrical breaker panel buzzing loudly in Block D hallway.",
        location="Block D Hallway",
    )
    assert second.status_code == 201
    inc2_id = second.json()["id"]

    # Staff cannot submit candidate review
    staff_rev = client.post(
        f"/incidents/{inc2_id}/ai/candidates/review",
        headers=staff_headers,
        json={"candidate_incident_id": inc1_id, "outcome": "CONFIRM_DUPLICATE"},
    )
    assert staff_rev.status_code == 403

    # Department Head confirms duplicate candidate
    rev = client.post(
        f"/incidents/{inc2_id}/ai/candidates/review",
        headers=head_headers,
        json={
            "candidate_incident_id": inc1_id,
            "outcome": "CONFIRM_DUPLICATE",
            "note": "Same Block D feeder panel",
        },
    )
    assert rev.status_code == 200
    assert rev.json()["outcome"] == "CONFIRM_DUPLICATE"

    # Perform lifecycle action so SERVICE_RECORD evidence exists, then re-analyze AI
    assert client.post(f"/incidents/{inc2_id}/action/acknowledge", headers=staff_headers).status_code == 200
    reanalyzed = client.post(f"/incidents/{inc2_id}/ai/analyze", headers=head_headers)
    assert reanalyzed.status_code == 200
    ai_body = reanalyzed.json()
    assert len(ai_body["candidate_reviews"]) == 1
    ev = ai_body["recommendation"]["evidence"]
    assert ev["evidence_count"] >= 3
    assert "Relevant service-record evidence is available." in ev["supporting_evidence"]
    assert "Human review feedback is available." in ev["supporting_evidence"]

    # Analytics summary includes live FeedbackEvaluator metrics
    analytics = client.get("/analytics/summary?days=30", headers=head_headers)
    assert analytics.status_code == 200
    eval_metrics = analytics.json()["ai_insights"]["ai_evaluation"]
    assert eval_metrics["total_reviews"] == 1
    assert eval_metrics["evaluated_reviews"] == 1
    assert eval_metrics["true_positive"] == 1
    assert eval_metrics["precision"] == 1.0


def test_user_self_deactivation_and_department_duplicate_update_guards(
    client, auth_headers, test_data
):
    admin_headers = auth_headers("admin")
    admin_id = test_data["users"]["admin"].id
    student_role_id = test_data["roles"]["STUDENT"].id

    # Admin cannot deactivate themselves
    self_deact = client.patch(
        f"/users/{admin_id}",
        headers=admin_headers,
        json={"is_active": False},
    )
    assert self_deact.status_code == 400

    # Admin cannot remove their own SUPER_ADMIN role
    self_demote = client.patch(
        f"/users/{admin_id}",
        headers=admin_headers,
        json={"role_id": student_role_id},
    )
    assert self_demote.status_code == 400

    # Updating a department to an existing code returns 400 cleanly (not 500)
    it_id = test_data["departments"]["IT"].id
    dup_update = client.put(
        f"/departments/{it_id}",
        headers=admin_headers,
        json={"code": "MAINTENANCE"},
    )
    assert dup_update.status_code == 400

    # ACADEMIC_ADMINISTRATION category resolves to seeded ACADEMIC_ADMIN department
    acad = _create_incident(
        client,
        auth_headers("student"),
        category="ACADEMIC_ADMINISTRATION",
        subcategory="CLASS_CONFLICT",
        title="Room clash for CS301",
        description="Two sections scheduled in Room 305 at 10 AM.",
        location="Room 305",
    )
    assert acad.status_code == 201
    assert acad.json()["responsible_department_id"] == test_data["departments"]["ACADEMIC_ADMIN"].id
