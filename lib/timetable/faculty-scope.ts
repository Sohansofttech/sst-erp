export interface FacultyDepartmentMapping {
  id: string;
  name: string;
  code: string;
  divisionId: string | null;
}

export interface FacultyDivisionLinks {
  teacherDepartment: string | null;
  staffDepartmentId?: string | null;
  staffDivisionIds: string[];
  userDivisionIds: string[];
}

export interface FacultyDivisionResolution {
  include: boolean;
  divisionLinked: boolean;
  departmentName: string;
}

function normalize(value: string | null | undefined): string {
  return value?.trim().toLocaleLowerCase() || "";
}

export function resolveFacultyDivision(
  links: FacultyDivisionLinks,
  departments: FacultyDepartmentMapping[],
  selectedDivisionId: string | undefined,
  institutionWideAdmin: boolean
): FacultyDivisionResolution {
  const departmentValue = normalize(links.teacherDepartment);
  const mappedDepartments = departmentValue
    ? departments.filter((department) =>
        [department.id, department.name, department.code].some(
          (candidate) => normalize(candidate) === departmentValue
        )
      )
    : [];
  const uniqueMappings = Array.from(
    new Map(mappedDepartments.map((department) => [department.id, department])).values()
  );
  const mappedDepartment = uniqueMappings.length === 1 ? uniqueMappings[0] : undefined;

  const divisionIds = new Set<string>();
  if (links.staffDepartmentId) {
    const staffDepartment = departments.find((department) => department.id === links.staffDepartmentId);
    if (staffDepartment?.divisionId) divisionIds.add(staffDepartment.divisionId);
  }
  for (const divisionId of links.staffDivisionIds) {
    if (divisionId) divisionIds.add(divisionId);
  }
  for (const divisionId of links.userDivisionIds) {
    if (divisionId) divisionIds.add(divisionId);
  }
  const hasAuthoritativeAssociation =
    !!links.staffDepartmentId || links.staffDivisionIds.length > 0 || links.userDivisionIds.length > 0;
  if (!hasAuthoritativeAssociation && mappedDepartment?.divisionId) {
    divisionIds.add(mappedDepartment.divisionId);
  }

  const divisionLinked = divisionIds.size > 0;
  const matchesDivision = !selectedDivisionId || divisionIds.has(selectedDivisionId);
  const include =
    matchesDivision ||
    (institutionWideAdmin && !divisionLinked);

  return {
    include,
    divisionLinked,
    departmentName: mappedDepartment?.name || links.teacherDepartment?.trim() || "Unassigned",
  };
}
