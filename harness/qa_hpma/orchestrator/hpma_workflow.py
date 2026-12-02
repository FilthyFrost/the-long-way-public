"""HPMA (Highly Persistent Multi-Agent) Resumable Orchestrator Blueprint & Gate Validator.

Implements the 6-phase persistent workflow described in hpma_qa_architecture_plan.md:
  Phase 0: Environment healthcheck + 4-layer persistence vault initialization
  Phase 1: Track A — 4 Cognitive-Isolated Human Personas blind Episodic Relay (max 2 GPU instances)
  Phase 2: Track B — 14 UI Screens x 3 Resolutions (720p/1080p/1440p) + EN/600p Edge Metrology
  Phase 3: Triage & Deduplication with strict 'No Evidence, No Issue' gate
  Phase 4: Post-Playtest Code Correlator (src/ unlocked ONLY after blind playtest seal)
  Phase 5: Chief QA Editor & Optimization Architect deliverables synthesis
"""

from __future__ import annotations
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Dict, List

from schemas import PLAYER_TURN_SCHEMA, UI_AUDIT_SCORECARD_SCHEMA, TRIAGED_ISSUE_SCHEMA
from personas import PERSONAS

DEFAULT_RUN_DIR = Path(
    "C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_runs/run_20261202_hpma_v9"
)
DEFAULT_REPORTS_DIR = Path(
    "C:/Users/XD/.gemini/antigravity/brain/702d4817-4088-41e7-bfb6-a317ff81ee0b/qa_reports"
)

PHASES = [
    "phase_0_pilot_smoke",
    "phase_1_track_a_blind_playtest",
    "phase_2_track_b_ui_metrology",
    "phase_3_triage_dedup",
    "phase_4_code_correlation",
    "phase_5_final_reports",
]


def load_or_init_state(run_dir: Path = DEFAULT_RUN_DIR) -> Dict[str, Any]:
    run_dir.mkdir(parents=True, exist_ok=True)
    for sub in ("checkpoints", "diaries", "evidence", "videos", "screenshots", "ui_metrology"):
        (run_dir / sub).mkdir(parents=True, exist_ok=True)
    state_file = run_dir / "run_state.json"
    if state_file.exists():
        return json.loads(state_file.read_text(encoding="utf-8"))
    state: Dict[str, Any] = {
        "run_id": run_dir.name,
        "status": "in_progress",
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "phases": {p: {"status": "pending"} for p in PHASES},
        "episodes": {},
        "personas": {pid: {"completedEpisodes": 0, "lastCheckpointPath": None} for pid in PERSONAS},
        "evidenceCount": 0,
    }
    save_state_atomic(run_dir, state)
    return state


def save_state_atomic(run_dir: Path, state: Dict[str, Any]) -> None:
    state["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    state_file = run_dir / "run_state.json"
    tmp = run_dir / "run_state.json.tmp"
    tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, state_file)


def validate_no_evidence_no_issue(issues_path: Path, base_dir: Path | None = None) -> Dict[str, Any]:
    """Enforces the strict 'No Evidence, No Issue' gate before Phase 5 report generation.

    Supports both top-level list and `{ "issues": [...] }` envelope formats, and verifies that
    every referenced evidence file exists on disk when `base_dir` is provided.
    """
    raw = json.loads(issues_path.read_text(encoding="utf-8"))
    items: List[Dict[str, Any]] = raw.get("issues", []) if isinstance(raw, dict) else raw
    rejected: List[str] = []
    missing_files: List[str] = []
    accepted: List[Dict[str, Any]] = []
    for item in items:
        issue_id = item.get("id") or item.get("issue_id") or "UNKNOWN"
        ev = item.get("evidence") or item.get("evidence_ids") or []
        if not ev:
            rejected.append(issue_id)
            continue
        if base_dir is not None:
            for rel in ev:
                p = Path(rel)
                if not p.is_absolute():
                    p = base_dir / rel
                if not p.exists():
                    missing_files.append(f"{issue_id}:{rel}")
        accepted.append(item)
    return {
        "accepted": len(accepted),
        "rejected": rejected,
        "missing_files": missing_files,
        "ok": len(rejected) == 0 and len(missing_files) == 0,
    }


WORKFLOW_MANIFEST = {
    "name": "road_trip_hpma_qa_v9",
    "schemas": {
        "player_turn": PLAYER_TURN_SCHEMA,
        "ui_scorecard": UI_AUDIT_SCORECARD_SCHEMA,
        "triaged_issue": TRIAGED_ISSUE_SCHEMA,
    },
    "personas": list(PERSONAS.keys()),
    "max_concurrent_gpu_browsers": 2,
    "reports_dir": str(DEFAULT_REPORTS_DIR),
}


if __name__ == "__main__":
    run_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_RUN_DIR
    artifact_base = run_dir.parent.parent
    issues_file = run_dir / "issues.json"
    if not issues_file.exists():
        print(json.dumps({"ok": False, "error": f"missing {issues_file}"}))
        sys.exit(1)
    res = validate_no_evidence_no_issue(issues_file, base_dir=artifact_base)
    print(json.dumps(res, indent=2, ensure_ascii=False))
    sys.exit(0 if res["ok"] else 1)
