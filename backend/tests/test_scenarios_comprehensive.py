from datetime import datetime, timedelta, timezone
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models.department import Department
from app.models.incident import Incident
from app.models.role import Role
from app.models.user import User
from app.security import hash_password
from app import seed as seed_module


def _login(client, email: str, password: str = "TestPassword@123") -> dict:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _create_user_via_admin(
    client,
    admin_headers: dict,
    name: str,
    email: str,
    role_id: int,
    department_id: int,
    password: str = "TestPassword@123",
) -> dict:
    res = client.post(
        "/users/",
        headers=admin_headers,
        json={
            "name": name,
            "email": email,
            "password": password,
            "role_id": role_id,
            "department_id": department_id,
            "is_active": True,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()


def _create_incident(client, headers: dict, **overrides) -> dict:
    payload = {
        "title": "Exam Hall Seat & Allocation Failure",
        "description": "Exam Hall A has no invigilator or seat allocation 15 minutes before exam.",
        "category": "EXAMINATION",
        "subcategory": "HALL_ALLOCATION",
        "location": "Exam Hall A",
        "impact": 5,
        "urgency": 5,
        "safety": 4,
        "deadline": 5,
        "recurrence": 1,
        "evidence_available": False,
    }
    payload.update(overrides)
    res = client.post("/incidents", headers=headers, json=payload)
    assert res.status_code == 201, res.text
    return res.json()


def test_staff_reports_unassigned_critical_exam_hall_and_head_assigns_it(
    client, auth_headers, test_data
):
    """
    End-to-end reproduction of the reported workflow:
    1. A STAFF user (e.g., created in Maintenance or Examination) submits an
       immediate critical Examination / Exam Hall incident while no active
       Examination staff exist yet.
    2. Verify incident is CRITICAL, unassigned (assigned_to_id=None), escalated
       to SUPER_ADMIN, and visible to the reporting staff, Examination Head, and Super Admin,
       while Maintenance Head cannot access or assign it.
    3. Admin creates an Examination Staff user; Examination Head sees the unassigned
       critical incident + new staff workload, assigns it, and staff resolves it.
    """
    admin_headers = auth_headers("admin")
    maint_head_headers = auth_headers("head")
    roles = test_data["roles"]
    depts = test_data["departments"]

    # Create a new Maintenance Staff user (reporter) and an Examination Head
    reporter_staff = _create_user_via_admin(
        client,
        admin_headers,
        name="New Staff Reporter",
        email="new.staff.reporter@test.com",
        role_id=roles["STAFF"].id,
        department_id=depts["MAINTENANCE"].id,
    )
    exam_head = _create_user_via_admin(
        client,
        admin_headers,
        name="Examination Head",
        email="exam.head@test.com",
        role_id=roles["DEPARTMENT_HEAD"].id,
        department_id=depts["EXAMINATION"].id,
    )

    reporter_headers = _login(client, reporter_staff["email"])
    exam_head_headers = _login(client, exam_head["email"])

    # Confirm /auth/me exposes department metadata for UI scoping
    me_exam = client.get("/auth/me", headers=exam_head_headers).json()
    assert me_exam["role"] == "DEPARTMENT_HEAD"
    assert me_exam["department_id"] == depts["EXAMINATION"].id
    assert me_exam["department_name"] == "Examination"
    assert me_exam["department_code"] == "EXAMINATION"

    # Reporting staff submits an immediate critical Examination / Exam Hall incident
    created = _create_incident(
        client,
        reporter_headers,
        title="Exam Hall Not Assigned - Immediate Critical",
        description="Final semester Exam Hall B has no room allocation and students are waiting.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall B",
        impact=5,
        urgency=5,
        safety=4,
        deadline=5,
        recurrence=1,
    )
    inc_id = created["id"]
    assert created["responsible_department_id"] == depts["EXAMINATION"].id
    assert created["assigned_to_id"] is None
    assert created["priority_level"] == "CRITICAL"
    assert created["escalation_level"] == "SUPER_ADMIN"
    assert created["status"] == "REPORTED"

    # Reporting staff MUST be able to view their own cross-department incident
    staff_list = client.get("/incidents", headers=reporter_headers)
    assert staff_list.status_code == 200
    assert inc_id in [i["id"] for i in staff_list.json()]

    staff_detail = client.get(f"/incidents/{inc_id}", headers=reporter_headers)
    assert staff_detail.status_code == 200

    # Reporting staff from Maintenance CANNOT process or read internal AI of Examination incident
    assert (
        client.post(f"/incidents/{inc_id}/action/acknowledge", headers=reporter_headers).status_code
        == 403
    )
    assert client.get(f"/incidents/{inc_id}/ai", headers=reporter_headers).status_code == 403

    # Maintenance Head CANNOT see or assign Examination incident
    assert client.get(f"/incidents/{inc_id}", headers=maint_head_headers).status_code == 404
    assert inc_id not in [i["id"] for i in client.get("/incidents", headers=maint_head_headers).json()]

    # Examination Head CAN see the unassigned critical Exam Hall incident
    exam_head_list = client.get("/incidents", headers=exam_head_headers)
    assert exam_head_list.status_code == 200
    assert inc_id in [i["id"] for i in exam_head_list.json()]
    assert client.get(f"/incidents/{inc_id}", headers=exam_head_headers).status_code == 200

    # Super Admin CAN also see the unassigned critical incident and escalation notification
    admin_list = client.get("/incidents", headers=admin_headers)
    assert admin_list.status_code == 200
    assert inc_id in [i["id"] for i in admin_list.json()]
    admin_notifs = client.get("/notifications", headers=admin_headers).json()
    assert any(n["incident_id"] == inc_id and n["notification_type"] == "ESCALATION" for n in admin_notifs)

    # Initially Examination Head has 0 staff in workload
    wk_before = client.get("/incidents/staff-workload", headers=exam_head_headers)
    assert wk_before.status_code == 200
    assert wk_before.json() == []

    # Super Admin creates an Examination Staff user
    exam_staff = _create_user_via_admin(
        client,
        admin_headers,
        name="Exam Coordinator Staff",
        email="exam.staff@test.com",
        role_id=roles["STAFF"].id,
        department_id=depts["EXAMINATION"].id,
    )
    exam_staff_headers = _login(client, exam_staff["email"])

    # Examination Head now sees the new staff in workload and assigns the critical incident
    wk_after = client.get("/incidents/staff-workload", headers=exam_head_headers).json()
    assert len(wk_after) == 1
    assert wk_after[0]["user_id"] == exam_staff["id"]

    assigned = client.post(
        f"/incidents/{inc_id}/assign",
        headers=exam_head_headers,
        json={"staff_user_id": exam_staff["id"], "note": "Urgent exam hall assignment"},
    )
    assert assigned.status_code == 200, assigned.text
    assert assigned.json()["assigned_to_id"] == exam_staff["id"]
    assert assigned.json()["assigned_resource_name"] == "Exam Coordinator Staff"
    assert assigned.json()["escalation_level"] == "SUPER_ADMIN"

    # Assigned Examination Staff completes lifecycle: acknowledge -> start -> resolve
    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/start", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/resolve", headers=exam_staff_headers).status_code == 200

    # Reporting staff (Maintenance) CAN verify their own cross-department report once resolved
    verified = client.post(
        f"/incidents/{inc_id}/action/verify",
        headers=reporter_headers,
        json={"note": "Exam hall assigned and verified"},
    )
    assert verified.status_code == 200
    assert verified.json()["status"] == "VERIFIED"

    # Reassigning a terminal VERIFIED incident must be rejected cleanly with 409
    reassign_closed = client.post(
        f"/incidents/{inc_id}/assign",
        headers=exam_head_headers,
        json={"staff_user_id": exam_staff["id"]},
    )
    assert reassign_closed.status_code == 409


def test_cross_dept_head_reporting_privacy_and_analytics_isolation(
    client, auth_headers, test_data
):
    """
    A Department Head who personally reports an issue in another department
    can view/track & verify their own report, but:
    - Cannot view internal AI details, trigger AI analysis, assign staff, or run staff actions on it.
    - Only sees their own report in /{id}/reports (not other users' co-reports).
    - Does not pollute their own department's /analytics/summary metrics.
    """
    maint_head_headers = auth_headers("head")
    student_headers = auth_headers("student")
    admin_headers = auth_headers("admin")
    depts = test_data["departments"]
    roles = test_data["roles"]

    exam_staff = _create_user_via_admin(
        client,
        admin_headers,
        name="Exam Staff",
        email="exam.staff2@test.com",
        role_id=roles["STAFF"].id,
        department_id=depts["EXAMINATION"].id,
    )
    exam_staff_headers = _login(client, exam_staff["email"])

    # Student reports an Examination incident with session_id first
    student_inc = _create_incident(
        client,
        student_headers,
        title="Exam Hall C Seating Conflict",
        description="Two batches assigned to Exam Hall C.",
        category="EXAMINATION",
        subcategory="SEATING_ISSUE",
        location="Exam Hall C",
        session_id="EXAM-2026-S1",
        impact=3,
        urgency=3,
        safety=1,
        deadline=3,
    )
    inc_id = student_inc["id"]

    # Maintenance Head also reports the same session issue (co-report attaches to inc_id)
    head_report = _create_incident(
        client,
        maint_head_headers,
        title="Exam Hall C Seating Conflict - Head Report",
        description="Confirmed double booking in Exam Hall C.",
        category="EXAMINATION",
        subcategory="SEATING_ISSUE",
        location="Exam Hall C",
        session_id="EXAM-2026-S1",
        impact=4,
        urgency=4,
        safety=1,
        deadline=4,
    )
    assert head_report["id"] == inc_id

    # Maintenance Head can view the incident and only THEIR OWN report in /reports
    assert client.get(f"/incidents/{inc_id}", headers=maint_head_headers).status_code == 200
    reports_res = client.get(f"/incidents/{inc_id}/reports", headers=maint_head_headers)
    assert reports_res.status_code == 200
    assert len(reports_res.json()) == 1
    assert reports_res.json()[0]["reported_by"] == test_data["users"]["head"].id

    # Maintenance Head is blocked from Examination Head/Staff operations on this incident
    assert client.get(f"/incidents/{inc_id}/ai", headers=maint_head_headers).status_code == 403
    assert client.post(f"/incidents/{inc_id}/ai/analyze", headers=maint_head_headers).status_code == 403
    assert (
        client.post(
            f"/incidents/{inc_id}/assign",
            headers=maint_head_headers,
            json={"staff_user_id": exam_staff["id"]},
        ).status_code
        == 403
    )
    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=maint_head_headers).status_code == 403

    # Maintenance Head's analytics summary must remain strictly scoped to MAINTENANCE (0 incidents)
    analytics = client.get("/analytics/summary?days=30", headers=maint_head_headers).json()
    assert analytics["total_incidents"] == 0

    # Exam staff resolves, and Maintenance Head (as co-reporter) can verify
    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/start", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/resolve", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/verify", headers=maint_head_headers).status_code == 200


def test_staff_cannot_verify_own_resolved_same_dept_incident(client, auth_headers):
    """
    Separation of duties: if a STAFF member reports an issue in their own department
    and gets auto-assigned and resolves it, they cannot verify their own resolution.
    Department Head or Super Admin must verify.
    """
    staff_headers = auth_headers("staff")
    head_headers = auth_headers("head")

    created = _create_incident(
        client,
        staff_headers,
        title="Broken Lab Bench",
        description="Lab bench leg collapsed in Workshop 2.",
        category="MAINTENANCE",
        subcategory="FURNITURE",
        location="Workshop 2",
        impact=2,
        urgency=2,
        safety=2,
        deadline=2,
    )
    inc_id = created["id"]
    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/start", headers=staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/resolve", headers=staff_headers).status_code == 200

    assert client.post(f"/incidents/{inc_id}/action/verify", headers=staff_headers).status_code == 403
    assert client.post(f"/incidents/{inc_id}/action/verify", headers=head_headers).status_code == 200


def test_emergency_overrides_and_legacy_aliases_trigger_critical_super_admin(
    client, auth_headers
):
    """
    All canonical emergency types plus legacy UI aliases (MEDICAL, VIOLENCE)
    must produce priority_level=CRITICAL, priority_score=5.0, escalation=SUPER_ADMIN.
    """
    student_headers = auth_headers("student")
    emergency_cases = [
        ("FIRE", "Lab 1"),
        ("MEDICAL_EMERGENCY", "Exam Hall 1"),
        ("IMMEDIATE_SECURITY_THREAT", "Main Gate"),
        ("MAJOR_ELECTRICAL_HAZARD", "Substation"),
        ("CRITICAL_CYBER_INCIDENT", "Server Room"),
        ("CRITICAL_INFRASTRUCTURE", "Exam Hall 2"),
        ("MEDICAL", "Gymnasium"),
        ("VIOLENCE", "Parking Lot"),
    ]
    for idx, (etype, loc) in enumerate(emergency_cases):
        inc = _create_incident(
            client,
            student_headers,
            title=f"Emergency {etype}",
            description=f"Emergency test case {idx} for {etype}.",
            category="SECURITY",
            subcategory="SAFETY_HAZARD",
            location=loc,
            impact=1,
            urgency=1,
            safety=1,
            deadline=1,
            incident_type=etype,
        )
        assert inc["priority_level"] == "CRITICAL", f"{etype} did not trigger CRITICAL"
        assert inc["priority_score"] == 5.0
        assert inc["escalation_level"] == "SUPER_ADMIN"


def test_assignment_validation_boundaries_and_user_department_reassignment(
    client, auth_headers, test_data
):
    """
    Verify all assignment RBAC & validation edges:
    - STAFF / STUDENT cannot call /assign -> 403
    - Assigning to STUDENT, DEPARTMENT_HEAD, or inactive STAFF -> 400
    - Assigning to STAFF from wrong department -> 400
    - Moving a STAFF user to EXAMINATION via PATCH /users/{id} enables assigning them to EXAMINATION incidents.
    """
    admin_headers = auth_headers("admin")
    head_headers = auth_headers("head")
    staff_headers = auth_headers("staff")
    student_headers = auth_headers("student")
    roles = test_data["roles"]
    depts = test_data["departments"]

    # Create an unassigned Examination incident
    exam_inc = _create_incident(
        client,
        student_headers,
        title="Invigilator Missing",
        description="No invigilator arrived in Exam Hall D.",
        category="EXAMINATION",
        subcategory="INVIGILATOR_UNAVAILABLE",
        location="Exam Hall D",
        impact=4,
        urgency=5,
        safety=1,
        deadline=5,
    )
    exam_inc_id = exam_inc["id"]
    assert exam_inc["assigned_to_id"] is None
    assert exam_inc["priority_level"] == "HIGH"
    assert exam_inc["escalation_level"] == "DEPARTMENT_HEAD"

    # STAFF and STUDENT cannot assign
    assert (
        client.post(
            f"/incidents/{exam_inc_id}/assign",
            headers=staff_headers,
            json={"staff_user_id": test_data["users"]["staff"].id},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/incidents/{exam_inc_id}/assign",
            headers=student_headers,
            json={"staff_user_id": test_data["users"]["staff"].id},
        ).status_code
        == 403
    )

    # Admin cannot assign a STUDENT or DEPARTMENT_HEAD or cross-dept STAFF
    assert (
        client.post(
            f"/incidents/{exam_inc_id}/assign",
            headers=admin_headers,
            json={"staff_user_id": test_data["users"]["student"].id},
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/incidents/{exam_inc_id}/assign",
            headers=admin_headers,
            json={"staff_user_id": test_data["users"]["head"].id},
        ).status_code
        == 400
    )
    assert (
        client.post(
            f"/incidents/{exam_inc_id}/assign",
            headers=admin_headers,
            json={"staff_user_id": test_data["users"]["staff"].id},
        ).status_code
        == 400
    )

    # Create an IT staff member, then move them to EXAMINATION via PATCH /users/{id}
    movable_staff = _create_user_via_admin(
        client,
        admin_headers,
        name="Movable Staff",
        email="movable@test.com",
        role_id=roles["STAFF"].id,
        department_id=depts["IT"].id,
    )
    moved = client.patch(
        f"/users/{movable_staff['id']}",
        headers=admin_headers,
        json={"department_id": depts["EXAMINATION"].id},
    )
    assert moved.status_code == 200
    assert moved.json()["department_id"] == depts["EXAMINATION"].id

    # Super Admin can now assign the Examination incident to the moved staff
    assigned = client.post(
        f"/incidents/{exam_inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": movable_staff["id"], "note": "Assigned by Super Admin"},
    )
    assert assigned.status_code == 200
    assert assigned.json()["assigned_to_id"] == movable_staff["id"]

    # Deactivated staff cannot be assigned
    client.patch(
        f"/users/{movable_staff['id']}",
        headers=admin_headers,
        json={"is_active": False},
    )
    deact_assign = client.post(
        f"/incidents/{exam_inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": movable_staff["id"]},
    )
    assert deact_assign.status_code == 400


def test_capacity_exhaustion_leaves_incident_unassigned_and_escalates(
    client, auth_headers
):
    """
    When all active staff in a department reach capacity (8 active incidents),
    the 9th incident must remain unassigned and escalate to DEPARTMENT_HEAD.
    """
    student_headers = auth_headers("student")
    for idx in range(8):
        res = _create_incident(
            client,
            student_headers,
            title=f"Maintenance Issue {idx}",
            description=f"Unique plumbing issue #{idx} in room {100 + idx}.",
            category="MAINTENANCE",
            subcategory="PLUMBING",
            location=f"Maint Room {100 + idx}",
            impact=2,
            urgency=2,
            safety=1,
            deadline=2,
        )
        assert res["assigned_to_id"] is not None

    ninth = _create_incident(
        client,
        student_headers,
        title="Maintenance Issue Overflow",
        description="9th issue when staff is at 100% capacity.",
        category="MAINTENANCE",
        subcategory="PLUMBING",
        location="Maint Room 999",
        impact=2,
        urgency=2,
        safety=1,
        deadline=2,
    )
    assert ninth["assigned_to_id"] is None
    assert ninth["escalation_level"] == "DEPARTMENT_HEAD"


def test_search_is_own_report_accuracy_across_roles(client, auth_headers, test_data):
    """
    Verify /incidents/search accurately reports is_own_report per role without leaking PII.
    """
    student_headers = auth_headers("student")
    other_student_headers = auth_headers("other_student")
    maint_staff_headers = auth_headers("staff")
    maint_head_headers = auth_headers("head")
    admin_headers = auth_headers("admin")

    inc = _create_incident(
        client,
        student_headers,
        title="Exam Hall Z Projector & Seating",
        description="Exam Hall Z has misplaced seating charts.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall Z",
    )
    inc_id = inc["id"]

    # Creator sees is_own_report = True
    r_creator = client.get("/incidents/search?q=Hall Z", headers=student_headers).json()
    assert len(r_creator) == 1 and r_creator[0]["is_own_report"] is True

    # Other student sees is_own_report = False
    r_other = client.get("/incidents/search?q=Hall Z", headers=other_student_headers).json()
    assert len(r_other) == 1 and r_other[0]["is_own_report"] is False

    # Maintenance staff & head (different dept, didn't report) see is_own_report = False
    r_mstaff = client.get("/incidents/search?q=Hall Z", headers=maint_staff_headers).json()
    assert len(r_mstaff) == 1 and r_mstaff[0]["is_own_report"] is False
    r_mhead = client.get("/incidents/search?q=Hall Z", headers=maint_head_headers).json()
    assert len(r_mhead) == 1 and r_mhead[0]["is_own_report"] is False

    # Super Admin sees is_own_report = True
    r_admin = client.get("/incidents/search?q=Hall Z", headers=admin_headers).json()
    assert len(r_admin) == 1 and r_admin[0]["is_own_report"] is True and r_admin[0]["id"] == inc_id


def test_seed_data_populates_heads_and_staff_for_all_seven_departments(tmp_path, monkeypatch):
    """
    Verify seed_data() creates all 4 roles, all 7 departments, and both
    DEPARTMENT_HEAD and STAFF accounts for every single department idempotently.
    """
    db_file = tmp_path / "seed_verify.db"
    eng = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=eng)
    TestSession = sessionmaker(autocommit=False, autoflush=False, bind=eng)

    monkeypatch.setattr(seed_module, "SessionLocal", TestSession)

    seed_module.seed_data()
    # Run twice to confirm idempotency
    seed_module.seed_data()

    db = TestSession()
    try:
        depts = db.query(Department).filter(Department.is_active.is_(True)).all()
        roles = {r.name: r for r in db.query(Role).all()}
        assert set(roles.keys()) == {"STUDENT", "STAFF", "DEPARTMENT_HEAD", "SUPER_ADMIN"}
        assert len(depts) == 7

        for dept in depts:
            heads = (
                db.query(User)
                .filter(
                    User.department_id == dept.id,
                    User.role_id == roles["DEPARTMENT_HEAD"].id,
                    User.is_active.is_(True),
                )
                .all()
            )
            staff = (
                db.query(User)
                .filter(
                    User.department_id == dept.id,
                    User.role_id == roles["STAFF"].id,
                    User.is_active.is_(True),
                )
                .all()
            )
            assert len(heads) >= 1, f"Missing DEPARTMENT_HEAD for {dept.code}"
            assert len(staff) >= 1, f"Missing STAFF for {dept.code}"
    finally:
        db.close()
        eng.dispose()


def test_all_seven_categories_route_to_active_departments_and_exam_session_policy(
    client, auth_headers, test_data
):
    """
    Verify every Decision Engine category routes to its matching department,
    and Examination HALL_ALLOCATION follows SESSION recurrence policy
    (merges only when non-null session_id matches; separates otherwise).
    """
    student_headers = auth_headers("student")
    depts = test_data["departments"]

    expected_dept_map = {
        "EXAMINATION": depts["EXAMINATION"].id,
        "ACADEMIC_ADMINISTRATION": depts["ACADEMIC_ADMIN"].id,
        "MAINTENANCE": depts["MAINTENANCE"].id,
        "SANITATION": depts["SANITATION"].id,
        "IT": depts["IT"].id,
        "SECURITY": depts["SECURITY"].id,
        "ADMINISTRATION": depts["ADMINISTRATION"].id,
    }
    subcat_map = {
        "EXAMINATION": "HALL_ALLOCATION",
        "ACADEMIC_ADMINISTRATION": "CLASS_CONFLICT",
        "MAINTENANCE": "ELECTRICAL",
        "SANITATION": "CLEANING",
        "IT": "NETWORK",
        "SECURITY": "SAFETY_HAZARD",
        "ADMINISTRATION": "ADMINISTRATIVE_SERVICE",
    }

    for cat, dept_id in expected_dept_map.items():
        inc = _create_incident(
            client,
            student_headers,
            title=f"Routing test for {cat}",
            description=f"Verifying department routing for category {cat}.",
            category=cat,
            subcategory=subcat_map[cat],
            location=f"Zone-{cat}",
            impact=3,
            urgency=3,
            safety=2,
            deadline=2,
        )
        assert inc["responsible_department_id"] == dept_id

    # Examination SESSION matching policy: same session_id merges, different/None stays separate
    s1_a = _create_incident(
        client,
        student_headers,
        title="Exam Hall M1 Session 1 First",
        description="Missing seating list in Exam Hall M1.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall M1",
        session_id="SESS-MORNING-1",
        impact=4,
        urgency=5,
        safety=2,
        deadline=5,
    )
    s1_b = _create_incident(
        client,
        student_headers,
        title="Exam Hall M1 Session 1 Second",
        description="Still no seating list in Exam Hall M1.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall M1",
        session_id="SESS-MORNING-1",
        impact=4,
        urgency=5,
        safety=2,
        deadline=5,
    )
    s2 = _create_incident(
        client,
        student_headers,
        title="Exam Hall M1 Session 2",
        description="Afternoon exam also missing seating list in Exam Hall M1.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall M1",
        session_id="SESS-AFTERNOON-2",
        impact=4,
        urgency=5,
        safety=2,
        deadline=5,
    )
    assert s1_b["id"] == s1_a["id"]
    assert s1_b["report_count"] == 2
    assert s2["id"] != s1_a["id"]


def test_co_reported_incident_sets_is_reported_by_me_hides_ai_history_and_notifies_all_reporters(
    client, auth_headers, test_data
):
    """
    When a STAFF user co-reports an existing incident in another department:
    - GET /incidents sets is_reported_by_me=True for both the primary reporter and co-reporter.
    - GET /incidents/{id}/history hides internal AI_* audit events from students and cross-dept reporters.
    - Resolving the incident notifies ALL reporters/co-reporters.
    """
    student_headers = auth_headers("student")
    maint_staff_headers = auth_headers("staff")
    admin_headers = auth_headers("admin")
    roles = test_data["roles"]
    depts = test_data["departments"]

    exam_head = _create_user_via_admin(
        client,
        admin_headers,
        name="Exam Head",
        email="exam.head.corep@test.com",
        role_id=roles["DEPARTMENT_HEAD"].id,
        department_id=depts["EXAMINATION"].id,
    )
    exam_staff = _create_user_via_admin(
        client,
        admin_headers,
        name="Exam Staff",
        email="exam.staff.corep@test.com",
        role_id=roles["STAFF"].id,
        department_id=depts["EXAMINATION"].id,
    )
    exam_head_headers = _login(client, exam_head["email"])
    exam_staff_headers = _login(client, exam_staff["email"])

    first = _create_incident(
        client,
        student_headers,
        title="Exam Hall E101 Seating Missing",
        description="Seating list missing in Exam Hall E101.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall E101",
        session_id="EXAM-E101-S1",
        impact=4,
        urgency=5,
        safety=2,
        deadline=5,
    )
    inc_id = first["id"]

    # Maintenance staff co-reports the same Exam Hall issue
    co = _create_incident(
        client,
        maint_staff_headers,
        title="Exam Hall E101 Confirmed Empty",
        description="Students waiting outside Exam Hall E101 with no hall assignment.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall E101",
        session_id="EXAM-E101-S1",
        impact=5,
        urgency=5,
        safety=2,
        deadline=5,
    )
    assert co["id"] == inc_id

    # Both primary student and co-reporting Maintenance staff see is_reported_by_me=True
    maint_list = client.get("/incidents", headers=maint_staff_headers).json()
    matched = [i for i in maint_list if i["id"] == inc_id]
    assert len(matched) == 1
    assert matched[0]["is_reported_by_me"] is True

    # Exam Head authorizes AI recommendation (creates AI_REVIEW_CONFIRMED history row)
    assert (
        client.post(
            f"/incidents/{inc_id}/ai/authorize",
            headers=exam_head_headers,
            json={"decision": "CONFIRMED", "note": "Internal AI confirmation"},
        ).status_code
        == 200
    )

    # Exam Head sees AI_REVIEW_CONFIRMED in history, while Student and Maintenance co-reporter do not
    head_actions = [h["action"] for h in client.get(f"/incidents/{inc_id}/history", headers=exam_head_headers).json()]
    student_actions = [h["action"] for h in client.get(f"/incidents/{inc_id}/history", headers=student_headers).json()]
    maint_actions = [h["action"] for h in client.get(f"/incidents/{inc_id}/history", headers=maint_staff_headers).json()]
    assert "AI_REVIEW_CONFIRMED" in head_actions
    assert "AI_REVIEW_CONFIRMED" not in student_actions
    assert "AI_REVIEW_CONFIRMED" not in maint_actions

    # Exam Staff completes lifecycle -> BOTH Student and Maintenance Staff get RESOLUTION notification
    assert client.post(f"/incidents/{inc_id}/action/acknowledge", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/start", headers=exam_staff_headers).status_code == 200
    assert client.post(f"/incidents/{inc_id}/action/resolve", headers=exam_staff_headers).status_code == 200

    student_notifs = client.get("/notifications", headers=student_headers).json()
    maint_notifs = client.get("/notifications", headers=maint_staff_headers).json()
    assert any(n["incident_id"] == inc_id and n["notification_type"] == "RESOLUTION" for n in student_notifs)
    assert any(n["incident_id"] == inc_id and n["notification_type"] == "RESOLUTION" for n in maint_notifs)


def test_unassigned_coreport_notifies_new_staff_and_reassign_same_staff_no_dup_notif(
    client, auth_headers, test_data
):
    """
    1. Incident created with no Examination staff -> unassigned.
    2. Examination staff added; second co-report auto-assigns them and creates ASSIGNMENT notification.
    3. Re-calling /assign with the already-assigned staff returns 200 without duplicating notifications.
    """
    student_headers = auth_headers("student")
    admin_headers = auth_headers("admin")
    roles = test_data["roles"]
    depts = test_data["departments"]

    first = _create_incident(
        client,
        student_headers,
        title="Exam Hall F201 Power & Seating",
        description="Exam Hall F201 allocation missing.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall F201",
        session_id="EXAM-F201",
        impact=4,
        urgency=5,
        safety=2,
        deadline=5,
    )
    inc_id = first["id"]
    assert first["assigned_to_id"] is None

    exam_staff = _create_user_via_admin(
        client,
        admin_headers,
        name="Late Exam Staff",
        email="late.exam.staff@test.com",
        role_id=roles["STAFF"].id,
        department_id=depts["EXAMINATION"].id,
    )
    exam_staff_headers = _login(client, exam_staff["email"])

    second = _create_incident(
        client,
        student_headers,
        title="Exam Hall F201 Follow-up",
        description="Follow-up report for Exam Hall F201.",
        category="EXAMINATION",
        subcategory="HALL_ALLOCATION",
        location="Exam Hall F201",
        session_id="EXAM-F201",
        impact=4,
        urgency=5,
        safety=2,
        deadline=5,
    )
    assert second["id"] == inc_id
    assert second["assigned_to_id"] == exam_staff["id"]

    notifs_before = [
        n for n in client.get("/notifications", headers=exam_staff_headers).json()
        if n["incident_id"] == inc_id and n["notification_type"] == "ASSIGNMENT"
    ]
    assert len(notifs_before) == 1

    # Re-assigning to the same staff returns 200 without spamming duplicate ASSIGNMENT notifications
    re_assign = client.post(
        f"/incidents/{inc_id}/assign",
        headers=admin_headers,
        json={"staff_user_id": exam_staff["id"]},
    )
    assert re_assign.status_code == 200
    notifs_after = [
        n for n in client.get("/notifications", headers=exam_staff_headers).json()
        if n["incident_id"] == inc_id and n["notification_type"] == "ASSIGNMENT"
    ]
    assert len(notifs_after) == 1


def test_user_create_and_update_rejects_blank_whitespace_names(client, auth_headers, test_data):
    admin_headers = auth_headers("admin")
    roles = test_data["roles"]
    depts = test_data["departments"]

    blank_create = client.post(
        "/users/",
        headers=admin_headers,
        json={
            "name": "   ",
            "email": "blank.name@test.com",
            "password": "TestPassword@123",
            "role_id": roles["STAFF"].id,
            "department_id": depts["IT"].id,
        },
    )
    assert blank_create.status_code == 422

    blank_update = client.patch(
        f"/users/{test_data['users']['staff'].id}",
        headers=admin_headers,
        json={"name": "   "},
    )
    assert blank_update.status_code == 422

