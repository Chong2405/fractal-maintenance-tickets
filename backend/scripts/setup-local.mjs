import { randomBytes } from "node:crypto";
import process from "node:process";
import console from "node:console";
import { Buffer } from "node:buffer";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { setDefaultResultOrder } from "node:dns";
import { createConnection } from "mysql2/promise";
import { argon2id, hash } from "argon2";

// Administrator credentials are read only from a masked prompt piped to stdin.
// The supplied CA must be independently obtained from the local installation.
const backend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(backend, "..");
const envPath = join(backend, ".env");
const caPath = process.env.FRACTAL_LOCAL_CA;
const ignored = spawnSync("git", ["check-ignore", "-q", "--", "backend/.env"], {
  cwd: root,
});
const tracked = spawnSync("git", ["ls-files", "--", "backend/.env"], {
  cwd: root,
  encoding: "utf8",
});
if (ignored.status !== 0 || tracked.status !== 0 || tracked.stdout.trim())
  throw new Error("The private environment file must be ignored and untracked");
if (process.platform !== "win32" || !caPath || process.stdin.isTTY) {
  throw new Error("Windows, FRACTAL_LOCAL_CA and masked stdin are required");
}
const bytes = [];
for await (const chunk of process.stdin) bytes.push(chunk);
const adminPassword = Buffer.concat(bytes)
  .toString("utf8")
  .replace(/\r?\n$/, "");
if (!adminPassword) throw new Error("Administrator input is required");
const ca = await readFile(caPath);
const suffix = randomBytes(5).toString("hex");
const schema = "fractal_l2_dev_" + suffix;
const account = "fr_l2_" + suffix;
const runtimePassword = randomBytes(32).toString("hex");
const sessionSecret = randomBytes(32).toString("hex");
const demoPasswords = Array.from({ length: 4 }, () =>
  randomBytes(20).toString("hex"),
);
setDefaultResultOrder("ipv4first");
const connectionOptions = {
  host: "localhost",
  port: 3307,
  ssl: { ca, rejectUnauthorized: true, verifyIdentity: true },
  multipleStatements: false,
};
let admin;
let envCreated = false;
let resourcesCreated = false;
try {
  admin = await createConnection({
    ...connectionOptions,
    user: "root",
    password: adminPassword,
  });
  const [identity] = await admin.query(
    "SELECT @@port AS port, VERSION() AS version, @@version_comment AS product, @@sql_mode AS mode",
  );
  const server = identity[0];
  if (
    server.port !== 3307 ||
    !String(server.version).startsWith("8.4.") ||
    !String(server.product).includes("MySQL") ||
    !String(server.mode).includes("STRICT")
  )
    throw new Error("Unexpected local MySQL identity or SQL mode");
  const [engines] = await admin.query(
    "SELECT SUPPORT FROM information_schema.ENGINES WHERE ENGINE = 'InnoDB'",
  );
  if (!engines.length || !["YES", "DEFAULT"].includes(engines[0].SUPPORT))
    throw new Error("InnoDB unavailable");
  const [schemas] = await admin.query(
    "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?",
    [schema],
  );
  const [accounts] = await admin.query(
    "SELECT User FROM mysql.user WHERE User = ? AND Host = '127.0.0.1'",
    [account],
  );
  if (schemas.length || accounts.length)
    throw new Error("Generated resource name already exists");

  // The empty file receives a user-only ACL before any secret is written.
  await writeFile(envPath, "", { flag: "wx" });
  envCreated = true;
  const aclScript = [
    "$ErrorActionPreference='Stop'",
    "$id=[System.Security.Principal.WindowsIdentity]::GetCurrent().User",
    "$acl=New-Object System.Security.AccessControl.FileSecurity",
    "$acl.SetOwner($id)",
    "$acl.SetAccessRuleProtection($true,$false)",
    "$rule=New-Object System.Security.AccessControl.FileSystemAccessRule($id,'FullControl','Allow')",
    "$acl.AddAccessRule($rule)",
    "[IO.File]::SetAccessControl($env:FRACTAL_ENV_PATH,$acl)",
    "$check=[IO.File]::GetAccessControl($env:FRACTAL_ENV_PATH)",
    "if(!$check.AreAccessRulesProtected -or $check.Access.Count -ne 1 -or $check.Access[0].IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value -ne $id.Value){exit 1}",
  ].join("; ");
  const acl = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", aclScript],
    { stdio: "ignore", env: { ...process.env, FRACTAL_ENV_PATH: envPath } },
  );
  if (acl.status !== 0)
    throw new Error("Could not establish a user-only environment file ACL");
  const lines = [
    "NODE_ENV=development",
    "PORT=3000",
    "DB_HOST=localhost",
    "DB_PORT=3307",
    `DB_NAME=${schema}`,
    `DB_USER=${account}`,
    `DB_PASSWORD=${runtimePassword}`,
    `SESSION_SECRET=${sessionSecret}`,
    `NODE_EXTRA_CA_CERTS="${caPath.replaceAll("\\", "/")}"`,
    ...["ALEX", "CASEY", "JORDAN", "MORGAN"].map(
      (name, index) => `DEMO_${name}_PASSWORD=${demoPasswords[index]}`,
    ),
  ];
  await writeFile(envPath, lines.join("\n") + "\n", { encoding: "utf8" });

  await admin.query(
    `CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
  );
  resourcesCreated = true;
  await admin.query(`USE \`${schema}\``);
  for (const filename of [
    "001_users.sql",
    "002_tickets.sql",
    "003_ticket_history.sql",
    "004_sessions.sql",
  ]) {
    await admin.query(
      await readFile(join(root, "database", "schema", filename), "utf8"),
    );
  }
  const procedures = [
    "001_create_ticket.sql",
    "002_assign_ticket.sql",
    "003_transition_ticket.sql",
    "004_add_ticket_comment.sql",
  ];
  for (const filename of procedures) {
    const source = await readFile(
      join(root, "database", "procedures", filename),
      "utf8",
    );
    await admin.query(
      source.replace(/^DELIMITER .*$/gm, "").replace(/END\$\$/, "END"),
    );
  }
  const users = [
    ["Alex Reed", "alex@example.test", "REPORTER"],
    ["Casey Park", "casey@example.test", "REPORTER"],
    ["Jordan Blake", "jordan@example.test", "OPERATOR"],
    ["Morgan Lee", "morgan@example.test", "OPERATOR"],
  ];
  const ids = [];
  for (let i = 0; i < users.length; i++) {
    const [result] = await admin.execute(
      "INSERT INTO users (display_name,email,password_hash,role) VALUES (?, ?, ?, ?)",
      [
        users[i][0],
        users[i][1],
        await hash(demoPasswords[i], { type: argon2id }),
        users[i][2],
      ],
    );
    ids.push(result.insertId);
  }
  async function create(reporter, title, asset, description) {
    const [result] = await admin.query("CALL sp_create_ticket(?, ?, ?, ?)", [
      reporter,
      title,
      asset,
      description,
    ]);
    return result[0][0].ticket_id;
  }
  await create(
    ids[0],
    "Receipt printer offline",
    "ATM-0451",
    "The printer does not respond after startup.",
  );
  const progress = await create(
    ids[1],
    "Network cabinet overheating",
    "NET-008",
    "The cabinet temperature alarm is active.",
  );
  await admin.query("CALL sp_assign_ticket(?, ?, ?)", [
    ids[2],
    progress,
    ids[3],
  ]);
  await admin.query("CALL sp_assign_ticket(?, ?, ?)", [
    ids[3],
    progress,
    ids[2],
  ]);
  await admin.query("CALL sp_transition_ticket(?, ?, 'IN_PROGRESS', ?, NULL)", [
    ids[2],
    progress,
    "Inspecting ventilation",
  ]);
  const resolved = await create(
    ids[0],
    "Card reader unresponsive",
    "ATM-012",
    "The card reader fails to initialize.",
  );
  await admin.query("CALL sp_assign_ticket(?, ?, ?)", [
    ids[2],
    resolved,
    ids[3],
  ]);
  await admin.query(
    "CALL sp_transition_ticket(?, ?, 'IN_PROGRESS', NULL, NULL)",
    [ids[3], resolved],
  );
  await admin.query("CALL sp_transition_ticket(?, ?, 'RESOLVED', NULL, ?)", [
    ids[3],
    resolved,
    "Replaced the faulty card reader.",
  ]);
  await admin.query("CALL sp_add_ticket_comment(?, ?, ?)", [
    ids[0],
    resolved,
    "Confirmed after repair.",
  ]);
  const pending = await create(
    ids[1],
    "Branch door sensor intermittent",
    "DOOR-014",
    "The door sensor reports intermittent open alarms.",
  );
  await admin.query("CALL sp_assign_ticket(?, ?, ?)", [
    ids[2],
    pending,
    ids[3],
  ]);

  await admin.query("CREATE USER ?@'127.0.0.1' IDENTIFIED BY ?", [
    account,
    runtimePassword,
  ]);
  for (const table of ["users", "tickets", "ticket_history"])
    await admin.query(
      `GRANT SELECT ON \`${schema}\`.\`${table}\` TO ?@'127.0.0.1'`,
      [account],
    );
  await admin.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON \`${schema}\`.sessions TO ?@'127.0.0.1'`,
    [account],
  );
  for (const proc of [
    "sp_create_ticket",
    "sp_assign_ticket",
    "sp_transition_ticket",
    "sp_add_ticket_comment",
  ])
    await admin.query(
      `GRANT EXECUTE ON PROCEDURE \`${schema}\`.\`${proc}\` TO ?@'127.0.0.1'`,
      [account],
    );
  const runtime = await createConnection({
    ...connectionOptions,
    database: schema,
    user: account,
    password: runtimePassword,
  });
  try {
    const [identity] = await runtime.query("SELECT CURRENT_USER() AS account");
    if (identity[0]?.account !== account + "@127.0.0.1")
      throw new Error("Unexpected runtime account");
    await runtime.query("SELECT 1 FROM users LIMIT 1");
    const [grants] = await runtime.query("SHOW GRANTS");
    const grantText = grants
      .map((row) => Object.values(row).join(" "))
      .join("\n");
    if (
      /ALL PRIVILEGES|WITH GRANT OPTION|GRANT (?:CREATE|DROP|ALTER)\b/i.test(
        grantText,
      )
    )
      throw new Error("Unexpected runtime privileges");
    const [tls] = await runtime.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if (!tls[0]?.Value) throw new Error("Runtime TLS was not established");
  } finally {
    await runtime.end();
  }
  console.log(
    `Created local schema ${schema} and restricted account ${account}; credentials are in backend/.env.`,
  );
} catch (error) {
  if (envCreated && !resourcesCreated) await unlink(envPath).catch(() => {});
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z0-9_]+$/.test(error.code)
      ? error.code
      : "SETUP_FAILED";
  console.error(
    resourcesCreated
      ? `Setup stopped (${code}). Review newly created schema ${schema} and account ${account}; no automatic deletion was attempted.`
      : `Setup stopped before database changes (${code}). Check local TLS, permissions and input.`,
  );
  process.exitCode = 1;
} finally {
  await admin?.end();
}
