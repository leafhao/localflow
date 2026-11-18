#!/usr/bin/env python3
"""在临时工作区验证已安装 LocalFlow Skill 的 CLI 备用入口。"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
HELPER = Path.home() / ".codex/skills/localflow/scripts/localflow.py"


class SkillSmoke(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="localflow-skill-")
        self.workspace = Path(self.temporary.name) / "workspace"
        self.env = dict(os.environ, LOCALFLOW_HOME=str(ROOT), LOCALFLOW_DATA_DIR=str(self.workspace))
        self.project = self.call("create_project", {"name": "技能验证", "prefix": "SKL"}, new=True)

    def tearDown(self):
        self.temporary.cleanup()

    def invoke(self, arguments, payload=None, success=True):
        result = subprocess.run([sys.executable, str(HELPER), *arguments],
                                input=json.dumps(payload, ensure_ascii=False) if payload is not None else None,
                                capture_output=True, text=True, env=self.env)
        if success:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout)
        self.assertNotEqual(result.returncode, 0)
        return json.loads(result.stderr)

    def call(self, op, payload=None, new=False, success=True):
        return self.invoke((["--allow-new-workspace"] if new else []) + ["call", op, "--input", "-"], payload or {}, success)

    def task(self, title, **fields):
        return self.call("create_issue", {"project_id": self.project["id"], "title": title, **fields})

    def test_attach_uploads_local_file_without_app(self):
        task = self.task("带附件")
        source = Path(self.temporary.name) / "结果 文档.txt"
        source.write_text("附件内容", encoding="utf-8")
        attachment = self.invoke(["attach", "--file", str(source), "--owner-type", "issue", "--owner-id", task["key"]])
        self.assertEqual(attachment["kind"], "attachment")
        self.assertEqual(attachment["data"]["name"], "结果 文档.txt")
        self.assertEqual(attachment["data"]["owner_id"], task["id"])
        issue = self.invoke(["context", task["key"]])
        self.assertEqual(issue["entities"][0]["data"]["sha256"], attachment["data"]["sha256"])

    def test_wrong_workspace_read_does_not_create_database(self):
        wrong = Path(self.temporary.name) / "typo"
        self.env["LOCALFLOW_DATA_DIR"] = str(wrong)
        error = self.invoke(["projects"], success=False)
        self.assertIn("没有数据库", error["error"])
        self.assertFalse(wrong.exists())

    def test_task_context_preserves_hierarchy_dependencies_and_document_index(self):
        parent = self.task("父任务")
        blocker = self.task("前置")
        child = self.task("执行项", parent_id=parent["id"], blocked_by=[blocker["id"]])
        self.call("save_entity", {"kind": "document", "data": {"project_id": self.project["id"], "title": "项目规则", "body": "约束和证据"}})
        context = self.invoke(["context", child["key"]])
        self.assertEqual(context["parent"]["id"], parent["id"])
        self.assertEqual(context["open_blockers"], [blocker["key"]])
        self.assertEqual(context["documents"][0]["title"], "项目规则")
        entity = self.invoke(["entity", context["documents"][0]["id"]])
        self.assertEqual(entity["data"]["body"], "约束和证据")
        self.assertEqual(self.invoke(["context", parent["key"]])["children"][0]["id"], child["id"])

    def test_reconnect_and_writeback_keep_existing_decision_and_new_artifact(self):
        t = self.task("待执行", handoff={"current": "原进度", "decisions": "保留既有口径", "questions": "", "next": "旧下一步"})
        context = self.invoke(["context", t["key"]])
        handoff = dict(context["issue"]["handoff"], current="生成本轮结果并通过核对", next="查看 /tmp/result.md 并验收")
        self.call("update_issue", {"id": t["id"], "revision": context["issue"]["revision"], "patch": {"status": "review", "handoff": handoff}})
        self.call("add_comment", {"issue_id": t["id"], "body": "本轮完成，成果 /tmp/result.md；校验通过，待用户验收。"})
        result = self.invoke(["context", t["key"]])
        self.assertEqual(result["issue"]["status"], "review")
        self.assertEqual(result["issue"]["handoff"]["decisions"], "保留既有口径")
        self.assertIn("/tmp/result.md", result["comments"][0]["body"])

    def test_stale_revision_fails_without_overwriting_newer_result(self):
        t = self.task("原任务")
        self.call("update_issue", {"id": t["id"], "revision": t["revision"], "patch": {"description": "另一连接的新结果"}})
        error = self.call("update_issue", {"id": t["id"], "revision": t["revision"], "patch": {"description": "旧内容覆盖"}}, success=False)
        self.assertIn("版本冲突", error["error"])
        self.assertEqual(self.invoke(["context", t["key"]])["issue"]["description"], "另一连接的新结果")

    def test_task_text_is_passed_literally_without_shell_execution(self):
        sentinel = Path(self.temporary.name) / "should-not-exist"
        title = f"保留 $(touch {sentinel}) `echo literal` 与 $HOME"
        task = self.task(title)
        self.assertEqual(task["title"], title)
        self.assertFalse(sentinel.exists())

    def test_custom_workflow_and_blocked_completion_remain_enforced(self):
        state = self.call("state")
        settings = state["settings"]
        settings["workflow"].append({"id": "verify", "name": "人工验收中", "category": "review"})
        self.call("update_settings", {"settings": settings})
        blocker = self.task("尚未完成前置")
        t = self.task("自定义状态任务", status="verify", blocked_by=[blocker["id"]])
        context = self.invoke(["context", t["key"]])
        self.assertTrue(any(w["id"] == "verify" and w["category"] == "review" for w in context["workflow"]))
        error = self.call("update_issue", {"id": t["id"], "revision": t["revision"], "patch": {"status": "done"}}, success=False)
        self.assertIn("阻塞", error["error"])
        self.assertEqual(self.invoke(["context", t["key"]])["issue"]["status"], "verify")

    def test_json_file_input_and_pagination(self):
        self.task("第一条")
        self.task("第二条")
        payload = Path(self.temporary.name) / "query.json"
        payload.write_text(json.dumps({"filters": {"project_id": self.project["id"]}, "offset": 1, "limit": 1}))
        result = self.invoke(["call", "query_issues", "--input", str(payload)])
        self.assertEqual(result["total"], 2)
        self.assertEqual(len(result["items"]), 1)
        self.assertEqual(self.invoke(["projects"])["projects"][0]["total_tasks"], 2)

    def test_shared_start_pinned_versions_and_task_context(self):
        shared = self.call("save_entity", {"kind":"context", "data":{"title":"共同输入边界", "body":"冻结口径", "sources":["/tmp/source.md"], "status":"confirmed", "default_include":True}})
        self.call("save_entity", {"kind":"context", "data":{"title":"猜测", "body":"待验证", "default_include":True}})
        self.assertEqual(self.invoke(["start"])["total"], 1)
        self.call("save_entity", {"kind":"context_ref", "data":{"project_id":self.project["id"], "context_id":shared["id"], "version":1, "notes":"项目例外单独保留"}})
        self.call("save_entity", {"kind":"context", "id":shared["id"], "revision":1, "data":{**shared["data"], "body":"新版口径"}})
        packet = self.invoke(["start", "--project", self.project["id"], "--max-chars", "4000"])
        self.assertEqual(packet["shared"][0]["body"], "冻结口径")
        self.assertTrue(packet["warnings"])
        task = self.task("接续验证")
        result = self.invoke(["context", task["key"]])
        self.assertEqual(result["work_context"]["shared"][0]["version"], 1)
        self.assertEqual(result["work_context"]["task"]["id"], task["id"])

    def test_chat_binding_checkpoint_and_automatic_resume(self):
        self.env["CODEX_THREAD_ID"] = "skill-chat-a"
        t = self.task("会话接续")
        self.call("save_memory", {"data":{"project_id":self.project["id"], "scope":"project", "node_id":self.project["id"], "title":"输入约定", "body":"本地资源", "status":"confirmed"}})
        entered = self.invoke(["resume", "--issue", t["key"]])
        self.assertEqual(entered["binding"]["data"]["session_key"], "skill-chat-a")
        self.assertEqual(entered["packet"]["memories"][0]["body"], "本地资源")
        other = self.call("create_project", {"name":"另一个项目", "prefix":"OTHER"})
        self.assertIn("切换前", self.invoke(["resume", "--project", other["id"]], success=False)["error"])
        saved = self.invoke(["checkpoint", "--input", "-"], {"binding_id":entered["binding"]["id"], "revision":entered["binding"]["revision"], "context_token":entered["packet"]["context_token"], "handoff":{"current":"完成阶段一", "decisions":"保留原口径", "questions":"待验收", "next":"检查文件"}, "artifacts":["/tmp/skill-output.md"]})
        self.assertTrue(saved["saved"])
        resumed = self.invoke(["resume"])
        self.assertEqual(resumed["packet"]["issue_id"], t["id"])
        self.assertEqual(resumed["packet"]["latest_checkpoint"]["id"], saved["checkpoint"]["id"])
        self.env["CODEX_THREAD_ID"] = "skill-chat-b"
        self.assertIn("有效项目", self.invoke(["resume"], success=False)["error"])
        self.env.pop("CODEX_THREAD_ID")
        self.assertIn("无法识别", self.invoke(["resume"], success=False)["error"])

if __name__ == "__main__":
    unittest.main(verbosity=2)
