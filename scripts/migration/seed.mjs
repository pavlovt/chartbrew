// Seeds a local Chartbrew for the re-runes migration. Run with the API up: node scripts/migration/seed.mjs
// Creates two users with their teams, a sample table, a connection, two datasets and three charts.
// Safe to run again: existing users, projects, connections, datasets and charts are reused by name.
import { execFileSync } from "node:child_process";

const API = process.env.SEED_API || "http://localhost:3201";
const PASSWORD = "Chartbrew-local-1!";
const USERS = [
  { name: "Mig Owner", email: "owner@example.test", team: "Migration team" },
  { name: "Mig Other", email: "other@example.test", team: "Other team" },
];

async function call(token, method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function signIn(user) {
  const credentials = { name: user.name, email: user.email, password: PASSWORD };
  try {
    return await call(null, "POST", "/user", credentials);
  } catch (error) {
    if (!error.message.includes("409")) throw error;
    return call(null, "POST", "/user/login", credentials);
  }
}

// Signup already makes a team; a second one would leave the first waiting at onboarding.
async function ensureTeam(token, userId, name) {
  const teams = await call(token, "GET", "/team");
  const team = teams.find((t) => t.TeamRoles?.some((r) => r.user_id === userId && r.role === "teamOwner"))
    || await call(token, "POST", "/team", { name });
  if (!team.onboardingCompletedAt) await call(token, "PATCH", `/team/${team.id}/onboarding`, { name, complete: true });
  return team;
}

async function findOrCreate(list, name, create) {
  return list.find((item) => item.name === name) || create();
}

function createSalesTable() {
  const sql = `
    CREATE TABLE IF NOT EXISTS mig_sales (id serial PRIMARY KEY, sold_at date NOT NULL, region text NOT NULL, amount integer NOT NULL);
    INSERT INTO mig_sales (sold_at, region, amount)
    SELECT date '2026-01-01' + (i % 180), (ARRAY['north','south','east','west'])[1 + i % 4], 10 + (i * 37) % 490
    FROM generate_series(1, 720) AS i
    WHERE NOT EXISTS (SELECT 1 FROM mig_sales);
  `;
  execFileSync("docker", ["exec", "-i", "mig-chartbrew-postgres-1", "psql", "-v", "ON_ERROR_STOP=1", "-U", "chartbrew", "-d", "chartbrew"], { input: sql });
}

async function seed() {
  createSalesTable();

  for (const user of USERS.slice(1)) {
    const session = await signIn(user);
    await ensureTeam(session.token, session.id, user.team);
  }

  const session = await signIn(USERS[0]);
  const { token } = session;
  const team = await ensureTeam(token, session.id, USERS[0].team);

  const projects = await call(token, "GET", `/project/team/${team.id}`);
  const project = await findOrCreate(projects, "Sales dashboard", () => call(token, "POST", "/project", {
    name: "Sales dashboard", team_id: team.id,
  }));
  await findOrCreate(projects, "Empty dashboard", () => call(token, "POST", "/project", {
    name: "Empty dashboard", team_id: team.id,
  }));

  const connections = await call(token, "GET", `/team/${team.id}/connections`);
  const connection = await findOrCreate(connections, "Own database", () => call(token, "POST", `/team/${team.id}/connections`, {
    name: "Own database",
    type: "postgres",
    subType: "postgres",
    host: "127.0.0.1",
    port: "3232",
    dbName: "chartbrew",
    username: "chartbrew",
    password: "chartbrew-dev",
    project_ids: [project.id],
  }));

  const datasets = await call(token, "GET", `/team/${team.id}/datasets`);
  const dataset = (name, xAxis, query) => findOrCreate(datasets, name, () => call(token, "POST", `/team/${team.id}/datasets/quick-create`, {
    name,
    draft: false,
    project_ids: [project.id],
    xAxis,
    yAxis: "root[].total",
    yAxisOperation: "sum",
    dataRequests: [{ connection_id: connection.id, query }],
  }));
  const byRegion = await dataset("Sales by region", "root[].region", "SELECT region, sum(amount)::int AS total FROM mig_sales GROUP BY region ORDER BY region");
  const byMonth = await dataset("Sales by month", "root[].month", "SELECT to_char(sold_at, 'YYYY-MM') AS month, sum(amount)::int AS total FROM mig_sales GROUP BY 1 ORDER BY 1");

  const detail = await call(token, "GET", `/project/${project.id}`);
  const charts = [
    ["Region bars", "bar", byRegion],
    ["Monthly line", "line", byMonth],
    ["Region share", "pie", byRegion],
  ];
  for (const [name, type, source] of charts) {
    const chart = await findOrCreate(detail.Charts || [], name, () => call(token, "POST", `/project/${project.id}/chart/quick-create`, {
      name,
      type,
      chartDatasetConfigs: [{ dataset_id: source.id }],
    }));
    await call(token, "POST", `/project/${project.id}/chart/${chart.id}/query`, {});
  }

  process.stdout.write(`Seeded ${API}. Sign in as ${USERS[0].email} or ${USERS[1].email}; the password is in this script.\n`);
}

seed().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
