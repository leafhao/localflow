#!/usr/bin/env python3
"""LocalFlow 的 JSON CLI 备用入口；不使用 shell、不直接访问 SQLite。"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

OPERATIONS = {
    "state", "get_issue", "query_issues", "create_project", "update_project",
    "delete_project", "create_milestone", "update_milestone", "delete_milestone",
    "create_issue", "update_issue", "add_comment", "edit_comment", "bulk_update",
    "trash_issues", "restore_issues", "copy_issue", "move_issues", "save_entity",
    "delete_entity", "update_settings", "undo", "reorder_issues", "purge_issues", "tick",
    "get_work_context", "get_context", "query_contexts", "bulk_contexts",
    "get_memory_context", "get_memory", "get_checkpoint", "save_memory", "agent_sessions", "agent_enter", "agent_checkpoint",
}


class RequestError(Exception):
    pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-new-workspace", action="store_true",
                        help="仅为用户明确要求的新工作区允许创建数据库")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("projects", help="项目索引和当前工作流")
    start = commands.add_parser("start", help="按公共、项目、任务组装有预算的启动上下文")
    start.add_argument("--project", help="本地项目 UUID")
    start.add_argument("--issue", help="本地任务 UUID 或编号")
    start.add_argument("--query", default="")
    start.add_argument("--offset", type=int, default=0)
    start.add_argument("--limit", type=int, default=12)
    start.add_argument("--max-chars", type=int, default=24000)
    resume = commands.add_parser("resume", help="进入或恢复当前聊天的目标，自动识别 Codex 会话")
    resume.add_argument("--project")
    resume.add_argument("--issue")
    resume.add_argument("--session", default=os.environ.get("CODEX_THREAD_ID"))
    resume.add_argument("--client", default="codex")
    resume.add_argument("--directory", default="")
    resume.add_argument("--abandon-reason", help="仅用户明确放弃未保存阶段时使用")
    checkpoint = commands.add_parser("checkpoint", help="保存当前会话检查点，输入必须含绑定版本和指纹")
    checkpoint.add_argument("--input", required=True)
    context = commands.add_parser("context", help="指定任务及其接续上下文")
    context.add_argument("id")
    entity = commands.add_parser("entity", help="读取一份文档或其他实体")
    entity.add_argument("id")
    call = commands.add_parser("call", help="调用 Store JSON 操作")
    call.add_argument("operation", choices=sorted(OPERATIONS))
    call.add_argument("--input", help="JSON 对象文件；- 表示 stdin")
    attach = commands.add_parser("attach", help="从本地文件添加附件，不需要打开 App")
    attach.add_argument("--file", required=True, help="本地文件路径")
    attach.add_argument("--owner-type", required=True, choices=("issue", "document", "context"))
    attach.add_argument("--owner-id", required=True, help="任务 UUID/编号，或文档/资料 UUID")
    args = parser.parse_args()

    root = Path(os.environ.get("LOCALFLOW_HOME", str(Path.home() / "workspace/localflow"))).expanduser().resolve()
    workspace = Path(os.environ.get("LOCALFLOW_DATA_DIR", str(Path.home() / "Library/Application Support/LocalFlow"))).expanduser().resolve()
    cli = root / "dist/desktop/cli.cjs"
    node = os.environ.get("LOCALFLOW_NODE") or shutil.which("node")
    if not node or not shutil.which(node):
        raise RequestError("找不到 Node；请核对 LOCALFLOW_NODE 和 LocalFlow 安装位置")
    if not cli.is_file():
        raise RequestError(f"找不到已构建的 LocalFlow CLI：{cli}；请核对 LOCALFLOW_HOME，不自动构建")
    if not (workspace / "localflow.sqlite").is_file() and not args.allow_new_workspace:
        raise RequestError(f"目标工作区没有数据库：{workspace}；为避免打开错误空库已停止。新工作区需显式 --allow-new-workspace")
    env = dict(os.environ, LOCALFLOW_DATA_DIR=str(workspace), NODE_NO_WARNINGS="1")

    def request(operation, payload=None):
        result = subprocess.run([node, str(cli), operation, json.dumps(payload or {}, ensure_ascii=False)],
                                cwd=str(root), env=env, capture_output=True, text=True, encoding="utf-8")
        if result.returncode:
            try:
                error = json.loads(result.stderr).get("error", result.stderr)
            except (ValueError, AttributeError):
                error = result.stderr.strip() or "LocalFlow CLI 执行失败"
            raise RequestError(error)
        try:
            return json.loads(result.stdout)
        except ValueError as error:
            raise RequestError("LocalFlow 没有返回有效 JSON") from error

    if args.command == "call":
        payload = {}
        if args.input:
            source = sys.stdin.read() if args.input == "-" else Path(args.input).expanduser().read_text(encoding="utf-8")
            payload = json.loads(source)
            if not isinstance(payload, dict):
                raise RequestError("载荷必须是 JSON 对象")
        return request(args.operation, payload)

    if args.command == "attach":
        source = Path(args.file).expanduser().resolve()
        if not source.is_file() or source.is_symlink():
            raise RequestError("附件路径必须是存在的普通文件；不接受目录或符号链接")
        return request("add_attachment", {
            "source": str(source),
            "owner_type": args.owner_type,
            "owner_id": args.owner_id,
        })

    if args.command == "checkpoint":
        source = sys.stdin.read() if args.input == "-" else Path(args.input).expanduser().read_text(encoding="utf-8")
        return request("agent_checkpoint", json.loads(source))

    if args.command == "resume":
        if not args.session:
            raise RequestError("无法识别当前聊天；请用 --session 提供当前客户端内唯一会话 ID")
        found = request("agent_sessions", {"client": args.client, "session_key":args.session})["items"]
        payload = {"client":args.client,"session_key":args.session,"directory":args.directory}
        if args.project: payload["project_id"] = args.project
        if args.issue: payload["issue_id"] = args.issue
        if args.abandon_reason: payload["abandon_reason"] = args.abandon_reason
        if found: payload["revision"] = found[0]["revision"]
        return request("agent_enter", payload)

    if args.command == "start":
        payload = {"query":args.query, "offset":args.offset, "limit":args.limit, "max_chars":args.max_chars}
        if args.project: payload["project_id"] = args.project
        if args.issue: payload["issue_id"] = args.issue
        return request("get_work_context", payload)

    if args.command == "projects":
        state = request("state")
        return {
            "dataDir": state["dataDir"], "workflow": state["settings"]["workflow"],
            "projects": [{**p, "total_tasks": sum(i["project_id"] == p["id"] and not i["deleted_at"] for i in state["issues"])} for p in state["projects"]],
        }
    if args.command == "entity":
        state = request("state")
        item = next((e for e in state["entities"] if e["id"] == args.id), None)
        if item is None:
            raise RequestError("实体不存在")
        return item

    result = request("get_issue", {"id": args.id})
    state = request("state")
    task = result["issue"]
    # 后续一致性读取以第二个快照为准，避免两次读之间出现 AI 并发修改。
    task = next((i for i in state["issues"] if i["id"] == task["id"]), None)
    if task is None:
        raise RequestError("任务在读取期间被删除，请重新核对")
    result["issue"] = task
    result["project"] = next((p for p in state["projects"] if p["id"] == task["project_id"]), None)
    result["comments"] = [c for c in state["comments"] if c["issue_id"] == task["id"]]
    result["events"] = [e for e in state["events"] if e["issue_id"] == task["id"]]
    result["entities"] = [e for e in state["entities"] if e["data"].get("issue_id") == task["id"] or e["data"].get("owner_id") == task["id"]]
    categories = {s["id"]: s["category"] for s in state["settings"]["workflow"]}

    def summary(i):
        return {k: i[k] for k in ("id", "key", "title", "status", "revision", "parent_id", "deleted_at", "archived", "checks", "handoff")}

    indexed = {i["id"]: i for i in state["issues"]}
    result.update({
        "dataDir": state["dataDir"], "workflow": state["settings"]["workflow"],
        "parent": summary(indexed[task["parent_id"]]) if task["parent_id"] in indexed else None,
        "children": [summary(i) for i in state["issues"] if i["parent_id"] == task["id"]],
        "blockers": [summary(indexed[k]) for k in task["blocked_by"] if k in indexed],
        "related": [summary(indexed[k]) for k in task["related_ids"] if k in indexed],
        "open_blockers": [indexed[k]["key"] for k in task["blocked_by"] if k in indexed and not indexed[k]["deleted_at"] and categories.get(indexed[k]["status"]) not in ("done", "cancelled")],
        "documents": [{"id": e["id"], "title": e["data"]["title"], "revision": e["revision"]} for e in state["entities"] if e["kind"] == "document" and e["data"].get("project_id") == task["project_id"]],
        "comments_total": len(result["comments"]), "events_total": len(result["events"]),
    })
    result["work_context"] = request("get_work_context", {"issue_id":task["id"]})
    result["comments"] = result["comments"][-20:]
    result["events"] = result["events"][-10:]
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(main(), ensure_ascii=False, indent=2))
    except (RequestError, ValueError, OSError) as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
