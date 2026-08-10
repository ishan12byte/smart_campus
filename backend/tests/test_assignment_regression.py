from datetime import datetime, timedelta, timezone

from app.models.incident import Incident


def _login(client, email: str, password: str = "TestPassword@123") -> dict:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def _create_user(
    client,
    admin_headers: dict,
    name: str,
    email: str,
    role_id: int,
    department_id: int,
) -> dict:
    res = client.post(
        "/users/",
        headers=admin_headers,
        json={
            "name": name,
            "email": email,
            "password": "TestPassword@123",
            "role_id": role_id,
            "department_id": department_id,
            "is_active": True,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


def _create_incident(client, headers: dict, **overrides) -> dict:
    payload = {
        "title": "Exam Hall Seat Allocation Missing",
        "description": "Students waiting outside Exam Hall G with no allocation.",
        "category": "EXAMINATION",
        "subcategory": "HALL_ALLOCATION",
        "location": "Exam Hall G",
        "impact": 4,
        "urgency": 5,
        "safety": 2,
        "deadline": 4,
        "recurrence": 1,
        "evidence_available": False,
    }
    payload.update(overrides)
    res = client.post("/incidents", headers=headers, json=payload)
    assert res.status_code == 201, res.text
    return res.json()


def test_super_admin_assigns_unassigned_reported_and_in_progress_and_reassigns(
    client, auth_headers, test_data
):
    admin_headers = auth_headers("admin")
    student_headers = auth_headers("student")
    roles = test_data["roles"]
    depts = test_data["departments"]

    # Create unassigned HIGH incident in EXAMINATION (no exam staff yet)
    inc = _create_incident(client, student_headers)
    inc_id = inc["id"]
    assert inc["assigned_to_id"] is None
    assert inc["escalation_level"] == "DEPARTMENT_HEAD"
    assert "could not be assigned" in (inc["escalation_reason"] or "").lower()

    # Admin moves incident to IN_PROGRESS before any staff is assigned (reproduces DB state)
    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=admin_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/start", headers=admin_headers).status_code == 200

    # Create two Examination staff and Examination head
    exam_staff_1 = _create_user(
        client, admin_headers, "Exam Staff One", "exam1@test.com", roles["STAFF"].id, depts["EXAMINATION"].id
    )
    exam_staff_2 = _create_user(
        client, admin_headers, "Exam Staff Two", "exam2@test.com", roles["STAFF"].id, depts["EXAMINATION"].id
    )
    exam_head = _create_user(
        client, admin_headers, "Exam Head", "examhead@test.com", roles["DEPARTMENT_HEAD"].id, depts["EXAMINATION"].id
    )
    staff1_headers = _login(client, exam_staff_1["email"])
    staff2_headers = _login(client, exam_staff_2["email"])
    exam_head_headers = _login(client, exam_head["email"])

    # Super Admin assigns the IN_PROGRESS unassigned incident to staff 1 with blank note
    assigned = client.post(
        f"/incidents/{inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": exam_staff_1["id"], "note": "   "},
    )
    assert assigned.status_code == 200, assigned.text
    assigned_body = assigned.json()
    assert assigned_body["assigned_to_id"] == exam_staff_1["id"]
    assert assigned_body["assigned_resource_name"] == "Exam Staff One"
    assert assigned_body["status"] == "IN_PROGRESS"
    # Unassignment-only escalation should clear once assigned
    assert assigned_body["escalation_level"] == "NONE"

    # Workload reflects 1 active incident on staff 1, 0 on staff 2
    wk_exam = client.get(
        f"/incidents/staff-workload?department_id={depts['EXAMINATION'].id}",
        headers=admin_headers,
    ).json()
    wk_map = {row["user_id"]: row["active_incidents"] for row in wk_exam}
    assert wk_map[exam_staff_1["id"]] == 1
    assert wk_map[exam_staff_2["id"]] == 0

    # Staff 1 received ASSIGNMENT notification
    notifs_1 = client.get("/notifications", headers=staff1_headers).json()
    assert any(n["incident_id"] == inc_id and n["notification_type"] == "ASSIGNMENT" for n in notifs_1)

    # Department Head reassigns to staff 2
    reassigned = client.post(
        f"/incidents/{inc_id}/assign",
        headers=exam_head_headers,
        json={"staff_user_id": exam_staff_2["id"], "note": "Rebalancing workload"},
    )
    assert reassigned.status_code == 200, reassigned.text
    assert reassigned.json()["assigned_to_id"] == exam_staff_2["id"]
    assert reassigned.json()["assigned_resource_name"] == "Exam Staff Two"

    # Staff 2 can now resolve the IN_PROGRESS incident
    resolved = client.post(f"/incidents/{inc_id}/action/resolve", headers=staff2_headers)
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "RESOLVED"

    # Audit history records clean fallback note and custom reassignment note
    hist = client.get(f"/incidents/{inc_id}/history", headers=admin_headers).json()
    assign_notes = [h["note"] for h in hist if h["action"] == "ASSIGN"]
    assert assign_notes == ["Assigned to Exam Staff One", "Rebalancing workload"]


def test_super_admin_assigns_unrouted_incident_without_department(
    client, db_session, auth_headers, test_data
):
    admin_headers = auth_headers("admin")
    roles = test_data["roles"]
    depts = test_data["departments"]

    it_staff = _create_user(
        client, admin_headers, "IT Staff", "it.staff.unrouted@test.com", roles["STAFF"].id, depts["IT"].id
    )
    it_head = _create_user(
        client, admin_headers, "IT Head", "it.head.unrouted@test.com", roles["DEPARTMENT_HEAD"].id, depts["IT"].id
    )
    it_head_headers = _login(client, it_head["email"])

    # Legacy/unrouted incident with responsible_department_id=None
    unrouted = Incident(
        title="Unrouted Legacy Incident",
        description="Needs routing via assignment.",
        category="IT",
        subcategory="NETWORK",
        location="Lab 5",
        reported_by=test_data["users"]["student"].id,
        responsible_department_id=None,
        priority_score=3.0,
        priority_level="MEDIUM",
        escalation_level="NONE",
        status="REPORTED",
    )
    db_session.add(unrouted)
    db_session.commit()
    db_session.refresh(unrouted)

    # Department Head cannot assign an incident without responsible_department_id
    assert client.get(f"/incidents/{unrouted.id}", headers=it_head_headers).status_code == 404

    # Super Admin assigns it to IT Staff -> populates responsible_department_id
    res = client.post(
        f"/incidents/{unrouted.id}/assign",
        headers=admin_headers,
        json={"staff_user_id": it_staff["id"]},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["assigned_to_id"] == it_staff["id"]
    assert body["responsible_department_id"] == depts["IT"].id

    # Now IT Department Head can inspect it
    assert client.get(f"/incidents/{unrouted.id}", headers=it_head_headers).status_code == 200


def test_assign_rejects_non_positive_staff_id_and_department_head_scope_enforced(
    client, auth_headers, test_data
):
    admin_headers = auth_headers("admin")
    maint_head_headers = auth_headers("head")
    student_headers = auth_headers("student")
    depts = test_data["departments"]
    roles = test_data["roles"]

    inc = _create_incident(client, student_headers)
    inc_id = inc["id"]

    # Invalid staff_user_id <= 0 rejected with 422
    bad_zero = client.post(
        f"/incidents/{inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": 0},
    )
    assert bad_zero.status_code == 422

    bad_neg = client.post(
        f"/incidents/{inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": -5},
    )
    assert bad_neg.status_code == 422

    # Non-existent positive ID -> 404
    missing = client.post(
        f"/incidents/{inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": 999999},
    )
    assert missing.status_code == 404

    # Department Head workload endpoint always ignores cross-dept department_id query param
    _create_user(
        client, admin_headers, "Exam Staff", "exam.scope@test.com", roles["STAFF"].id, depts["EXAMINATION"].id
    )
    wk_for_maint_head = client.get(
        f"/incidents/staff-workload?department_id={depts['EXAMINATION'].id}",
        headers=maint_head_headers,
    )
    assert wk_for_maint_head.status_code == 200
    assert all(row["department_id"] == depts["MAINTENANCE"].id for row in wk_for_maint_head.json())

    # Super Admin without filter sees staff across multiple departments
    wk_for_admin = client.get("/incidents/staff-workload", headers=admin_headers)
    assert wk_for_admin.status_code == 200
    dept_ids = {row["department_id"] for row in wk_for_admin.json()}
    assert depts["MAINTENANCE"].id in dept_ids
    assert depts["EXAMINATION"].id in dept_ids


def test_assign_preserves_sla_escalation_when_overdue(client, auth_headers, test_data):
    admin_headers = auth_headers("admin")
    student_headers = auth_headers("student")
    roles = test_data["roles"]
    depts = test_data["departments"]

    past_deadline = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    overdue_inc = _create_incident(
        client,
        student_headers,
        sla_deadline=past_deadline,
        impact=3,
        urgency=3,
        safety=2,
        deadline=3,
    )
    assert overdue_inc["escalation_level"] == "DEPARTMENT_HEAD"

    exam_staff = _create_user(
        client, admin_headers, "Exam Staff SLA", "exam.sla@test.com", roles["STAFF"].id, depts["EXAMINATION"].id
    )
    assigned = client.post(
        f"/incidents/{overdue_inc['id']}/assign",
        headers=admin_headers,
        json={"staff_user_id": exam_staff["id"]},
    )
    assert assigned.status_code == 200
    body = assigned.json()
    assert body["assigned_to_id"] == exam_staff["id"]
    assert body["escalation_level"] == "DEPARTMENT_HEAD"
    assert "service timeline" in (body["escalation_reason"] or "").lower()


def test_assign_rejects_cross_department_and_terminal_incidents(
    client, auth_headers, test_data
):
    admin_headers = auth_headers("admin")
    maint_head_headers = auth_headers("head")
    student_headers = auth_headers("student")
    roles = test_data["roles"]
    depts = test_data["departments"]

    exam_staff = _create_user(
        client, admin_headers, "Exam Staff Guard", "exam.guard@test.com", roles["STAFF"].id, depts["EXAMINATION"].id
    )
    exam_inc = _create_incident(client, student_headers)

    # Maintenance Department Head cannot see or assign an Examination incident -> 404
    cross_head = client.post(
        f"/incidents/{exam_inc['id']}/assign",
        headers=maint_head_headers,
        json={"staff_user_id": test_data["users"]["staff"].id},
    )
    assert cross_head.status_code == 404

    # If Maintenance Department Head personally reports an Examination incident, they can view it
    # but still cannot assign it -> 403
    own_cross_inc = _create_incident(
        client,
        maint_head_headers,
        title="Cross-dept Head Report",
        location="Exam Hall X",
    )
    own_cross_assign = client.post(
        f"/incidents/{own_cross_inc['id']}/assign",
        headers=maint_head_headers,
        json={"staff_user_id": exam_staff["id"]},
    )
    assert own_cross_assign.status_code == 403

    # Super Admin cannot assign a Maintenance staff to an Examination incident -> 400
    wrong_dept = client.post(
        f"/incidents/{exam_inc['id']}/assign",
        headers=admin_headers,
        json={"staff_user_id": test_data["users"]["staff"].id},
    )
    assert wrong_dept.status_code == 400

    # Assign validly, resolve, and verify terminal status blocks reassignment -> 409
    assert (
        client.post(
            f"/incidents/{exam_inc['id']}/assign",
            headers=admin_headers,
            json={"staff_user_id": exam_staff["id"]},
        ).status_code
        == 200
    )
    assert client.post(f"/incidents/{exam_inc['id']}/action/acknowledge", headers=admin_headers).status_code == 200
    assert client.post(f"/incidents/{exam_inc['id']}/action/start", headers=admin_headers).status_code == 200
    assert client.post(f"/incidents/{exam_inc['id']}/action/resolve", headers=admin_headers).status_code == 200

    terminal_assign = client.post(
        f"/incidents/{exam_inc['id']}/assign",
        headers=admin_headers,
        json={"staff_user_id": exam_staff["id"]},
    )
    assert terminal_assign.status_code == 409
