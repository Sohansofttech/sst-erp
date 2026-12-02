INSERT INTO "Permission" ("id", "name", "code", "description")
VALUES (
    gen_random_uuid(),
    'Bulk Student Import',
    'students:import',
    'Validate and import institution-scoped student roster files.'
)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role_row."id", import_permission."id"
FROM "Role" AS role_row
JOIN "Permission" AS import_permission
  ON import_permission."code" = 'students:import'
WHERE UPPER(role_row."code") = 'ADMISSIONS_OFFICER'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
