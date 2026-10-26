import { z } from "zod";
export const statuses = [
  "backlog",
  "todo",
  "in_progress",
  "review",
  "done",
  "cancelled",
] as const;
export const statusNames: Record<string, string> = {
  backlog: "待规划",
  todo: "待办",
  in_progress: "进行中",
  review: "待验收",
  done: "已完成",
  cancelled: "已取消",
};
const text = z.string().max(200000),
  key = z.string().min(1),
  nullableKey = key.nullable().default(null);
export const dateSchema = z
  .string()
  .refine(
    (v) =>
      v === "" ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v) &&
        !Number.isNaN(Date.parse(v)) &&
        new Date(v).toISOString().slice(0, 10) === v),
    "日期无效",
  )
  .default("");
export const checkSchema = z
  .object({
    id: key,
    text: z.string().trim().min(1).max(2000),
    done: z.boolean(),
  })
  .strict();
export const handoffSchema = z
  .object({ current: text, decisions: text, questions: text, next: text })
  .strict();
export const issueInput = z
  .object({
    project_id: key,
    title: z.string().trim().min(1).max(300),
    description: text.default(""),
    status: key.default("todo"),
    priority: z.number().int().min(0).max(3).default(2),
    labels: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
    due_date: dateSchema,
    parent_id: nullableKey,
    milestone_id: nullableKey,
    blocked_by: z.array(key).max(200).default([]),
    checks: z
      .array(checkSchema)
      .max(200)
      .refine(
        (v) => new Set(v.map((i) => i.id)).size === v.length,
        "验收项 ID 不能重复",
      )
      .default([]),
    handoff: handoffSchema.default({
      current: "",
      decisions: "",
      questions: "",
      next: "",
    }),
    archived: z.boolean().default(false),
    estimate: z.number().min(0).max(10000).default(0),
    assignee_id: nullableKey,
    cycle_id: nullableKey,
    start_date: dateSchema,
    deleted_at: z.string().nullable().default(null),
    related_ids: z.array(key).max(200).default([]),
    duplicate_of: nullableKey,
    rank: z.number().finite().default(0),
  })
  .strict();
export const projectInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    prefix: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9]{1,9}$/),
    description: text.default(""),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#7575e8"),
    status: z
      .enum(["planned", "active", "paused", "done", "cancelled"])
      .default("planned"),
    start_date: dateSchema,
    target_date: dateSchema,
    archived: z.boolean().default(false),
    lead_id: nullableKey,
    health: z.enum(["on_track", "at_risk", "off_track"]).default("on_track"),
    priority: z.number().int().min(0).max(3).default(2),
  })
  .strict();
export const milestoneInput = z
  .object({
    project_id: key,
    name: z.string().trim().min(1).max(120),
    due_date: dateSchema,
  })
  .strict();
export const filterSchema = z.object({
  milestone_id: z.string().default("all"),
  exclude_statuses: z.array(z.string()).default([]),
  project_id: z.string().default("all"),
  status: z.string().default("all"),
  priority: z.number().int().min(-1).max(3).default(-1),
  label: z.string().default(""),
  assignee_id: z.string().default("all"),
  cycle_id: z.string().default("all"),
  due: z.enum(["any", "overdue", "today", "week"]).default("any"),
  query: z.string().default(""),
  archived: z.boolean().default(false),
});
export type Filters = z.infer<typeof filterSchema>;
export const contextContent = z
  .object({
    title: z.string().trim().min(1).max(200),
    folder_id: z.string().min(1).nullable().default(null),
    type: z
      .enum(["document", "snippet", "script", "guide", "memory"])
      .default("document"),
    tags: z
      .array(z.string().trim().min(1).max(60))
      .max(30)
      .transform((v) => [...new Set(v)])
      .default([]),
    language: z.string().trim().max(40).default("plaintext"),
    favorite: z.boolean().default(false),
    category: z
      .enum(["goal", "background", "resource", "convention", "decision"])
      .default("background"),
    summary: z.string().max(2000).default(""),
    body: text.default(""),
    sources: z.array(z.string().trim().min(1).max(2000)).max(20).default([]),
    status: z.enum(["draft", "confirmed", "deprecated"]).default("draft"),
    review_date: dateSchema,
    default_include: z.boolean().default(false),
  })
  .strict();
export const bulkContextInput = z
  .object({
    changes: z
      .array(
        z
          .object({
            id: z.string().min(1),
            revision: z.number().int().positive(),
            patch: contextContent.partial(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();
export const workContextInput = z
  .object({
    project_id: z.string().optional(),
    issue_id: z.string().optional(),
    query: z.string().max(500).default(""),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(50).default(12),
    max_chars: z.number().int().min(4000).max(100000).default(24000),
  })
  .strict();
export const nodeMemoryContent = z
  .object({
    project_id: key,
    scope: z.enum(["project", "milestone", "issue"]),
    node_id: key,
    title: z.string().trim().min(1).max(200),
    body: text.default(""),
    category: z
      .enum(["fact", "decision", "constraint", "question"])
      .default("fact"),
    status: z.enum(["draft", "confirmed", "deprecated"]).default("draft"),
    inherit: z.boolean().default(true),
    sources: z.array(z.string().min(1).max(2000)).max(20).default([]),
    review_date: dateSchema,
  })
  .strict();
export const checkpointContent = z
  .object({
    handoff: handoffSchema,
    artifacts: z.array(z.string().min(1).max(2000)).max(30).default([]),
  })
  .strict();
export const agentEnterInput = z
  .object({
    client: z.string().trim().min(1).max(100),
    session_key: z.string().trim().min(1).max(300),
    project_id: key.optional(),
    issue_id: key.optional(),
    directory: z.string().max(2000).default(""),
    revision: z.number().int().positive().optional(),
    checkpoint: checkpointContent.optional(),
    abandon_reason: z.string().trim().min(1).max(2000).optional(),
    context_token: key.optional(),
  })
  .strict();
export const agentCheckpointInput = z
  .object({
    binding_id: key,
    revision: z.number().int().positive(),
    context_token: key,
    ...checkpointContent.shape,
  })
  .strict();
export const memoryContextInput = z
  .object({
    project_id: key.optional(),
    issue_id: key.optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(50).default(12),
    max_chars: z.number().int().min(8000).max(100000).default(24000),
  })
  .strict();
export const entitySchemas = {
  memory: nodeMemoryContent,
  memory_version: z
    .object({
      project_id: key,
      memory_id: key,
      version: z.number().int().positive(),
      content: nodeMemoryContent,
      saved_at: z.string().datetime(),
    })
    .strict(),
  agent_binding: z
    .object({
      client: key,
      session_key: key,
      project_id: key,
      issue_id: key.nullable(),
      directory: z.string(),
      context_token: key,
      checkpointed: z.boolean(),
      last_checkpoint_id: key.nullable(),
    })
    .strict(),
  agent_checkpoint: z
    .object({
      project_id: key,
      issue_id: key.nullable(),
      binding_id: key,
      context_token: key,
      ...checkpointContent.shape,
    })
    .strict(),
  knowledge_category: z
    .object({
      name: z.string().trim().min(1).max(80),
      parent_id: z.string().min(1).nullable().default(null),
    })
    .strict(),
  context: contextContent,
  context_version: z
    .object({
      context_id: key,
      version: z.number().int().positive(),
      content: contextContent,
      saved_at: z.string().datetime(),
    })
    .strict(),
  context_ref: z
    .object({
      project_id: key,
      context_id: key,
      version: z.number().int().positive(),
      notes: z.string().max(10000).default(""),
    })
    .strict(),
  time_entry: z.object({
    issue_id: key,
    started_at: z.string().datetime(),
    ended_at: z.string().datetime().nullable().default(null),
    note: z.string().max(2000).default(""),
  }),
  view: z.object({
    name: key,
    filters: filterSchema,
    sort: z
      .enum(["priority", "updated", "due", "title", "rank"])
      .default("priority"),
    group: z
      .enum(["status", "project", "priority", "assignee", "none"])
      .default("status"),
    layout: z.enum(["board", "list", "tree"]).default("list"),
  }),
  template: z.object({
    name: key,
    project_id: nullableKey,
    issue: issueInput.partial(),
  }),
  cycle: z.object({
    name: key,
    project_id: key,
    start_date: dateSchema,
    end_date: dateSchema,
    archived: z.boolean().default(false),
  }),
  document: z.object({
    title: key,
    project_id: nullableKey,
    body: text.default(""),
  }),
  member: z.object({
    name: key,
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .default("#8580f9"),
  }),
  initiative: z.object({
    name: key,
    description: text.default(""),
    project_ids: z.array(key).default([]),
    status: z.enum(["planned", "active", "done"]).default("planned"),
    start_date: dateSchema,
    target_date: dateSchema,
  }),
  rule: z.object({
    name: key,
    enabled: z.boolean().default(true),
    event: z.enum(["issue_created", "issue_status_changed", "issue_overdue"]),
    project_id: nullableKey,
    when_status: z.string().default(""),
    when_label: z.string().default(""),
    set_status: z.string().default(""),
    set_priority: z.number().int().min(-1).max(3).default(-1),
    set_assignee: z.string().default(""),
    add_label: z.string().default(""),
    notify: z.boolean().default(false),
  }),
  notification: z.object({
    title: key,
    body: text.default(""),
    issue_id: nullableKey,
    read: z.boolean().default(false),
    dedupe: key,
  }),
  attachment: z.object({
    name: key,
    mime: z.string(),
    size: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    owner_type: z.enum(["issue", "document", "context"]),
    owner_id: key,
    project_id: nullableKey,
  }),
  session: z.object({
    issue_id: key,
    title: key,
    url: z
      .string()
      .refine(
        (v) =>
          /^https?:\/\//.test(v) ||
          /^codex:\/\/threads\/[a-zA-Z0-9-]+$/.test(v),
        "仅支持网页链接或 Codex 对话链接",
      ),
    notes: text.default(""),
  }),
  project_update: z.object({
    project_id: key,
    body: text.min(1),
    health: z.enum(["on_track", "at_risk", "off_track"]),
  }),
} as const;
export type EntityKind = keyof typeof entitySchemas;
export type Entity = {
  id: string;
  kind: EntityKind;
  data: any;
  revision: number;
  created_at: string;
  updated_at: string;
};
export const settingsSchema = z.object({
  workflow: z
    .array(z.object({ id: key, name: key, category: z.enum(statuses) }))
    .min(6)
    .max(50)
    .default(
      statuses.map((id) => ({ id, name: statusNames[id], category: id })),
    ),
  notifications: z.boolean().default(true),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings = () => settingsSchema.parse({});
export type IssueInput = z.infer<typeof issueInput>;
export type Issue = IssueInput & {
  id: string;
  key: string;
  revision: number;
  created_at: string;
  updated_at: string;
};
export type Project = z.infer<typeof projectInput> & {
  id: string;
  next_number: number;
  created_at: string;
};
export type Milestone = z.infer<typeof milestoneInput> & { id: string };
export type Comment = {
  id: string;
  issue_id: string;
  body: string;
  author: string;
  created_at: string;
};
export type Event = {
  id: string;
  issue_id: string | null;
  action: string;
  actor: string;
  created_at: string;
  detail: string;
};
export type Snapshot = {
  format: 2;
  projects: Project[];
  milestones: Milestone[];
  issues: Issue[];
  comments: Comment[];
  events: Event[];
  entities: Entity[];
  settings: Settings;
};
export type State = Snapshot & {
  dataDir: string;
  backupWarning: string | null;
  projectDeleteTokens: Record<string, string>;
  workspaceRevision: string;
  canUndo: boolean;
};
export const deleteProjectInput = z
  .object({
    id: key,
    confirm_name: key,
    token: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const operations = [
  "state",
  "create_project",
  "update_project",
  "delete_project",
  "create_milestone",
  "update_milestone",
  "delete_milestone",
  "create_issue",
  "update_issue",
  "add_comment",
  "edit_comment",
  "trash_issues",
  "restore_issues",
  "copy_issue",
  "move_issues",
  "bulk_update",
  "reorder_issues",
  "purge_issues",
  "save_entity",
  "delete_entity",
  "update_settings",
  "undo",
  "tick",
  "query_issues",
  "get_issue",
  "query_contexts",
  "bulk_contexts",
  "get_context",
  "get_work_context",
  "get_memory_context",
  "get_memory",
  "get_checkpoint",
  "save_memory",
  "agent_enter",
  "agent_checkpoint",
  "agent_sessions",
  "restore_snapshot",
] as const;
export type Operation = (typeof operations)[number];
export function category(settings: Settings, status: string) {
  return settings.workflow.find((w) => w.id === status)?.category || status;
}
export function matches(i: Issue, f: Filters, today: string) {
  const week = new Date(today + "T12:00:00");
  week.setDate(week.getDate() + 7);
  const end = week.toISOString().slice(0, 10);
  return (
    !i.deleted_at &&
    !(f.exclude_statuses || []).includes(i.status) &&
    i.archived === f.archived &&
    (f.project_id === "all" || i.project_id === f.project_id) &&
    (f.status === "all" || i.status === f.status) &&
    (!f.milestone_id ||
      f.milestone_id === "all" ||
      (i.milestone_id || "none") === f.milestone_id) &&
    (f.priority < 0 || i.priority === f.priority) &&
    (!f.label || i.labels.includes(f.label)) &&
    (f.assignee_id === "all" || (i.assignee_id || "none") === f.assignee_id) &&
    (f.cycle_id === "all" || (i.cycle_id || "none") === f.cycle_id) &&
    (!f.query ||
      `${i.key} ${i.title} ${i.description} ${i.labels.join(" ")} ${Object.values(i.handoff).join(" ")}`
        .toLowerCase()
        .includes(f.query.toLowerCase())) &&
    (f.due === "any" ||
      (!!i.due_date &&
        (f.due === "overdue"
          ? i.due_date < today
          : f.due === "today"
            ? i.due_date === today
            : i.due_date >= today && i.due_date <= end)))
  );
}
