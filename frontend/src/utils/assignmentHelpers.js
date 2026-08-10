export function getEligibleStaffForIncident(staffWorkload, incident) {
  if (!Array.isArray(staffWorkload)) return [];
  const deptId = incident?.responsible_department_id;
  return staffWorkload.filter(
    (s) => deptId == null || Number(s.department_id) === Number(deptId)
  );
}

export function resolveSelectedStaffId(incident, deptStaff, selectionOverride) {
  const safeStaff = Array.isArray(deptStaff) ? deptStaff : [];
  const currentAssignedId = incident?.assigned_to_id;
  const defaultSelected =
    currentAssignedId != null &&
    safeStaff.some((s) => String(s.user_id) === String(currentAssignedId))
      ? String(currentAssignedId)
      : "";

  if (selectionOverride !== undefined) {
    if (selectionOverride === "") {
      return "";
    }
    if (safeStaff.some((s) => String(s.user_id) === String(selectionOverride))) {
      return String(selectionOverride);
    }
  }

  return defaultSelected;
}

export function getAssignmentButtonState({
  incident,
  selectedStaffId,
  deptStaff,
  busy = false,
  isBusyRow = false,
  unassignedLabel = "Assign",
  reassignLabel = "Reassign",
  assignedLabel = "Assigned",
} = {}) {
  const hasStaff = Array.isArray(deptStaff) && deptStaff.length > 0;
  const isAlreadyAssigned = incident?.assigned_to_id != null;
  const isUnchanged =
    isAlreadyAssigned &&
    Boolean(selectedStaffId) &&
    String(selectedStaffId) === String(incident.assigned_to_id);

  if (isBusyRow) {
    return {
      disabled: true,
      label: "Assigning...",
      title: "Saving staff assignment",
    };
  }

  if (!hasStaff) {
    return {
      disabled: true,
      label: unassignedLabel,
      title: "No active staff available in this department",
    };
  }

  if (!selectedStaffId) {
    return {
      disabled: true,
      label: isAlreadyAssigned ? reassignLabel : unassignedLabel,
      title: "Select a staff member first",
    };
  }

  if (isUnchanged) {
    return {
      disabled: true,
      label: assignedLabel,
      title: "Already assigned to this staff member. Select another staff member to reassign.",
    };
  }

  return {
    disabled: Boolean(busy),
    label: isAlreadyAssigned ? reassignLabel : unassignedLabel,
    title: isAlreadyAssigned
      ? "Reassign incident to selected staff member"
      : "Assign incident to selected staff member",
  };
}

export function formatAssignmentSuccessMessage(updatedIncident, fallbackStaffName = "") {
  const incCode =
    updatedIncident?.id != null
      ? `INC-${String(updatedIncident.id).padStart(3, "0")}`
      : "Incident";
  const staffName =
    updatedIncident?.assigned_resource_name || fallbackStaffName || "selected staff";
  return `Assigned ${incCode} to ${staffName}.`;
}
