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
const text = z.string().max(100000);
export const checkSchema = z
  .object({
    id: z.string().min(1),
    text: z.string().trim().min(1).max(2000),
    done: z.boolean(),
  })
  .strict();
export const handoffSchema = z
  .object({ current: text, decisions: text, questions: text, next: text })
  .strict();
export const issueInput = z
  .object({
    project_id: z.string().min(1),
    title: z.string().trim().min(1).max(300),
    description: text.default(""),
    status: z.enum(statuses).default("todo"),
    priority: z.number().int().min(0).max(3).default(2),
    labels: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
    due_date: z
      .string()
      .refine(
        (v) =>
          v === "" ||
          (/^\d{4}-\d{2}-\d{2}$/.test(v) &&
            !Number.isNaN(Date.parse(v)) &&
            new Date(v).toISOString().slice(0, 10) === v),
        "日期无效",
      )
      .default(""),
    parent_id: z.string().nullable().default(null),
    milestone_id: z.string().nullable().default(null),
    blocked_by: z.array(z.string().min(1)).max(100).default([]),
    checks: z
      .array(checkSchema)
      .max(200)
      .refine(
        (items) => new Set(items.map((i) => i.id)).size === items.length,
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
  })
  .strict();
export const milestoneInput = z
  .object({
    project_id: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    due_date: issueInput.shape.due_date,
  })
  .strict();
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
  format: 1;
  projects: Project[];
  milestones: Milestone[];
  issues: Issue[];
  comments: Comment[];
  events: Event[];
};
export type State = Snapshot & {
  dataDir: string;
  backupWarning: string | null;
  projectDeleteTokens: Record<string, string>;
};
export const deleteProjectInput = z
  .object({
    id: z.string().min(1),
    confirm_name: z.string().min(1),
    token: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type Operation =
  | "state"
  | "create_project"
  | "update_project"
  | "delete_project"
  | "create_milestone"
  | "create_issue"
  | "update_issue"
  | "add_comment";
