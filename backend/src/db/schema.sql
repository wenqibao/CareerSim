-- CareerSim Agents V1.1 数据库结构（A 角色维护）
-- 依据计划书第十二章；允许合并表结构，但不丢失核心关联：
-- 学员→会话→工单/文件/提交/测试/事件/运行/评价，事件可回溯到工具调用与业务对象。
-- 所有时间字段为 ISO8601 字符串（UTC），由应用层写入。

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE,
  display_name   TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('student', 'manager')),
  password_hash  TEXT NOT NULL,
  password_salt  TEXT NOT NULL,
  password_iter  INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at     TEXT NOT NULL
);

-- 可撤销会话令牌：只存 token 的 sha256，泄露库文件也无法直接登录
CREATE TABLE IF NOT EXISTS auth_sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked_at  TEXT,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);

CREATE TABLE IF NOT EXISTS projects (
  id           TEXT PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  description  TEXT NOT NULL,
  domain       TEXT NOT NULL DEFAULT 'software',
  scenario_key TEXT NOT NULL,
  mode         TEXT NOT NULL DEFAULT 'baseline',
  status       TEXT NOT NULL DEFAULT 'active',
  created_at   TEXT NOT NULL
);

-- 可验收任务模板：模板即“标准需求”，Agent 不得随意生成无法交付的任务
CREATE TABLE IF NOT EXISTS task_templates (
  id                    TEXT PRIMARY KEY,
  project_id            TEXT NOT NULL REFERENCES projects(id),
  code                  TEXT NOT NULL,
  title                 TEXT NOT NULL,
  type                  TEXT NOT NULL CHECK (type IN ('development', 'bug', 'change', 'special', 'delivery')),
  priority              TEXT NOT NULL DEFAULT 'P1',
  description           TEXT NOT NULL,
  acceptance_criteria   TEXT NOT NULL,          -- JSON string[]
  acceptance_suite      TEXT NOT NULL,          -- public | baseline | change
  order_index           INTEGER NOT NULL DEFAULT 0,
  UNIQUE (project_id, code)
);

CREATE TABLE IF NOT EXISTS requirements (
  id                    TEXT PRIMARY KEY,
  project_id            TEXT NOT NULL REFERENCES projects(id),
  session_id            TEXT REFERENCES training_sessions(id),
  code                  TEXT NOT NULL,
  title                 TEXT NOT NULL,
  description           TEXT NOT NULL,
  status                TEXT NOT NULL DEFAULT 'proposed',  -- proposed | active | delivered
  acceptance_criteria   TEXT NOT NULL,
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  activated_at          TEXT
);

CREATE TABLE IF NOT EXISTS training_sessions (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id),
  student_id    TEXT NOT NULL REFERENCES users(id),
  manager_id    TEXT REFERENCES users(id),
  mode          TEXT NOT NULL DEFAULT 'training' CHECK (mode IN ('training', 'assessment')),
  status        TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'running', 'completed', 'archived')),
  phase         TEXT NOT NULL DEFAULT 'setup',
  started_at    TEXT,
  completed_at  TEXT,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_student ON training_sessions(student_id);

CREATE TABLE IF NOT EXISTS training_session_deletions (
  session_id TEXT PRIMARY KEY REFERENCES training_sessions(id),
  deleted_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  deleted_at TEXT NOT NULL
);
CREATE VIEW IF NOT EXISTS active_training_sessions AS
  SELECT s.* FROM training_sessions s
    WHERE NOT EXISTS (SELECT 1 FROM training_session_deletions d WHERE d.session_id = s.id);

CREATE TABLE IF NOT EXISTS tickets (
  id                    TEXT PRIMARY KEY,
  session_id            TEXT NOT NULL REFERENCES training_sessions(id),
  code                  TEXT NOT NULL,
  title                 TEXT NOT NULL,
  type                  TEXT NOT NULL CHECK (type IN ('development', 'bug', 'change', 'special', 'delivery')),
  priority              TEXT NOT NULL DEFAULT 'P1' CHECK (priority IN ('P0', 'P1', 'P2', 'P3')),
  status                TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'in_progress', 'in_review', 'accepting', 'rework', 'done', 'archived')),
  description           TEXT NOT NULL,
  acceptance_criteria   TEXT NOT NULL,
  acceptance_suite      TEXT NOT NULL DEFAULT 'baseline',
  parent_ticket_id      TEXT REFERENCES tickets(id),
  requirement_id        TEXT REFERENCES requirements(id),
  source_event_id       TEXT,
  assignee_id           TEXT REFERENCES users(id),
  created_by            TEXT NOT NULL,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  claimed_at            TEXT,
  closed_at             TEXT,
  order_index           INTEGER NOT NULL DEFAULT 0,
  UNIQUE (session_id, code)
);
CREATE INDEX IF NOT EXISTS idx_tickets_session ON tickets(session_id, status);

-- 工作区文件：content 为唯一事实来源，version 用于乐观并发控制
CREATE TABLE IF NOT EXISTS project_files (
  id                TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL REFERENCES training_sessions(id),
  path              TEXT NOT NULL,
  language          TEXT NOT NULL DEFAULT 'javascript',
  content           TEXT NOT NULL,
  original_content  TEXT NOT NULL,
  version           INTEGER NOT NULL DEFAULT 1,
  updated_by        TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (session_id, path)
);

-- 不可变提交快照：提交后不可编辑、不可覆盖
CREATE TABLE IF NOT EXISTS code_submissions (
  id                TEXT PRIMARY KEY,
  session_id        TEXT NOT NULL REFERENCES training_sessions(id),
  ticket_id         TEXT REFERENCES tickets(id),
  workspace_version TEXT NOT NULL,
  summary           TEXT NOT NULL,
  snapshot          TEXT NOT NULL,          -- JSON [{path, content, version}]
  status            TEXT NOT NULL DEFAULT 'submitted'
                    CHECK (status IN ('submitted', 'accepting', 'accepted', 'rejected')),
  test_run_id       TEXT,
  attempt           INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_submissions_session ON code_submissions(session_id);

CREATE TABLE IF NOT EXISTS test_runs (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES training_sessions(id),
  ticket_id       TEXT REFERENCES tickets(id),
  submission_id   TEXT REFERENCES code_submissions(id),
  kind            TEXT NOT NULL CHECK (kind IN ('public', 'submission', 'regression')),
  suite           TEXT NOT NULL,
  status          TEXT NOT NULL
                  CHECK (status IN ('queued', 'running', 'passed', 'failed', 'timeout', 'infra_error')),
  total           INTEGER NOT NULL DEFAULT 0,
  passed          INTEGER NOT NULL DEFAULT 0,
  failed          INTEGER NOT NULL DEFAULT 0,
  duration_ms     INTEGER NOT NULL DEFAULT 0,
  output_excerpt  TEXT NOT NULL DEFAULT '',
  error_kind      TEXT,
  workspace_version TEXT,
  started_at      TEXT,
  finished_at     TEXT,
  created_at      TEXT NOT NULL,
  created_by      TEXT
);

CREATE TABLE IF NOT EXISTS test_results (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL REFERENCES test_runs(id),
  suite       TEXT NOT NULL,
  case_name   TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('pass', 'fail', 'skip')),
  duration_ms INTEGER NOT NULL DEFAULT 0,
  message     TEXT NOT NULL DEFAULT '',
  hidden      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_test_results_run ON test_results(run_id);

CREATE TABLE IF NOT EXISTS business_events (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL,
  session_id      TEXT REFERENCES training_sessions(id),
  ticket_id       TEXT REFERENCES tickets(id),
  payload         TEXT NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  dedupe_key      TEXT UNIQUE,
  parent_event_id TEXT,
  job_id          TEXT,
  error           TEXT,
  created_at      TEXT NOT NULL,
  processed_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_status ON business_events(status, created_at);

CREATE TABLE IF NOT EXISTS agent_runs (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES training_sessions(id),
  agent           TEXT NOT NULL,
  trigger_event_id TEXT,
  trigger_type    TEXT NOT NULL,
  mode            TEXT NOT NULL CHECK (mode IN ('rule', 'model')),
  status          TEXT NOT NULL DEFAULT 'running'
                  CHECK (status IN ('running', 'succeeded', 'failed', 'terminated')),
  steps           INTEGER NOT NULL DEFAULT 0,
  input_summary   TEXT NOT NULL DEFAULT '',
  output_summary  TEXT NOT NULL DEFAULT '',
  error           TEXT,
  started_at      TEXT NOT NULL,
  finished_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_agent_runs_session ON agent_runs(session_id, started_at);

CREATE TABLE IF NOT EXISTS tool_calls (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL REFERENCES agent_runs(id),
  session_id  TEXT NOT NULL,
  agent       TEXT NOT NULL,
  tool_name   TEXT NOT NULL,
  args        TEXT NOT NULL DEFAULT '{}',
  result      TEXT NOT NULL DEFAULT '{}',
  ok          INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_messages (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES training_sessions(id),
  agent       TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('agent', 'system', 'student')),
  content     TEXT NOT NULL,
  run_id      TEXT,
  visibility  TEXT NOT NULL DEFAULT 'shared' CHECK (visibility IN ('shared', 'internal')),
  meta        TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS student_actions (
  id          TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES training_sessions(id),
  actor_id    TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id   TEXT NOT NULL DEFAULT '',
  detail      TEXT NOT NULL DEFAULT '{}',
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skill_profiles (
  id          TEXT PRIMARY KEY,
  student_id  TEXT NOT NULL REFERENCES users(id),
  session_id  TEXT,
  version     INTEGER NOT NULL DEFAULT 0,
  scores      TEXT NOT NULL DEFAULT '{}',
  coverage    TEXT NOT NULL DEFAULT '{}',
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evaluation_reports (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL REFERENCES training_sessions(id),
  student_id    TEXT NOT NULL REFERENCES users(id),
  rules_version TEXT NOT NULL,
  scores        TEXT NOT NULL,
  coverage      TEXT NOT NULL,
  evidence      TEXT NOT NULL,
  summary       TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  session_id  TEXT,
  ref_type    TEXT NOT NULL DEFAULT '',
  ref_id      TEXT NOT NULL DEFAULT '',
  result      TEXT NOT NULL DEFAULT '{}',
  error       TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          TEXT PRIMARY KEY,
  actor_id    TEXT NOT NULL,
  actor_role  TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  before      TEXT NOT NULL DEFAULT '{}',
  after       TEXT NOT NULL DEFAULT '{}',
  reason      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);
