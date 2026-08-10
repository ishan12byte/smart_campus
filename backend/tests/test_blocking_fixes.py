from unittest.mock import patch

from decision_engine.categories import CATEGORIES

from app.schemas import IncidentCreate
from app.services.decision_engine_adapter import run_decision_engine


def test_auth_me_includes_role_name(client, auth_headers):
    for user_key, expected_role in [
        ("student", "STUDENT"),
        ("staff", "STAFF"),
        ("head", "DEPARTMENT_HEAD"),
        ("admin", "SUPER_ADMIN"),
    ]:
        response = client.get("/auth/me", headers=auth_headers(user_key))
        assert response.status_code == 200
        data = response.json()
        assert data["role"] == expected_role
        assert "role_id" in data


def test_get_incident_categories_returns_decision_engine_categories(client):
    response = client.get("/incidents/categories")
    assert response.status_code == 200
    data = response.json()
    assert set(data.keys()) == set(CATEGORIES.keys())
    assert "ELECTRICAL" in data["MAINTENANCE"]["subcategories"]


def test_incident_action_accepts_empty_body(client, auth_headers):
    student_headers = auth_headers("student")
    staff_headers = auth_headers("staff")

    created = client.post(
        "/incidents",
        headers=student_headers,
        json={
            "title": "Empty Body Action Test",
            "description": "Power socket sparking",
            "category": "MAINTENANCE",
            "subcategory": "ELECTRICAL",
            "location": "Lab 101",
        },
    )
    assert created.status_code == 201
    incident_id = created.json()["id"]

    # Empty body POST (no JSON payload) should succeed
    ack = client.post(
        f"/incidents/{incident_id}/action/acknowledge",
        headers=staff_headers,
    )
    assert ack.status_code == 200
    assert ack.json()["status"] == "ACKNOWLEDGED"

    # Empty JSON object {} should also succeed
    start = client.post(
        f"/incidents/{incident_id}/action/start",
        headers=staff_headers,
        json={},
    )
    assert start.status_code == 200
    assert start.json()["status"] == "IN_PROGRESS"


def test_decision_engine_adapter_only_assigns_staff_and_uses_positive_ids(
    db_session, test_data
):
    # Deactivate the MAINTENANCE staff member; only DEPARTMENT_HEAD remains active in MAINTENANCE.
    staff = test_data["users"]["staff"]
    staff.is_active = False
    db_session.commit()

    payload = IncidentCreate(
        title="Only Head Active",
        description="Broken pipe",
        category="MAINTENANCE",
        subcategory="PLUMBING",
        location="Block B",
    )

    captured_inputs = []
    from app.services import decision_engine_adapter

    original_process = decision_engine_adapter.process_decision

    def spy_process(decision_input):
        captured_inputs.append(decision_input)
        return original_process(decision_input)

    with patch.object(
        decision_engine_adapter, "process_decision", side_effect=spy_process
    ):
        result, department, _, _ = run_decision_engine(
            db_session, payload, test_data["users"]["student"]
        )

    assert department.code == "MAINTENANCE"
    assert len(captured_inputs) == 1
    di = captured_inputs[0]
    assert di.report.id > 0
    assert di.new_incident_id > 0
    # DEPARTMENT_HEAD must NOT be included as an assignable staff resource
    assert di.resources == []
    assert result.assignment.resource is None
