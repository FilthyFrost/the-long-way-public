"""Strong JSON Schemas for the HPMA (Highly Persistent Multi-Agent) QA Pipeline."""

PLAYER_TURN_SCHEMA = {
    "type": "object",
    "required": ["human_thought", "emotion_state", "friction_signal", "next_action"],
    "properties": {
        "human_thought": {"type": "string", "minLength": 5},
        "emotion_state": {
            "type": "string",
            "enum": ["curious", "delighted", "focused", "confused", "frustrated", "annoyed", "stuck"],
        },
        "friction_signal": {
            "type": "object",
            "required": ["detected"],
            "properties": {
                "detected": {"type": "boolean"},
                "category": {
                    "type": "string",
                    "enum": [
                        "onboarding_clarity",
                        "controls_feel",
                        "aim_hitbox_friction",
                        "stuck_collision",
                        "ui_readability",
                        "ui_layout",
                        "ui_ambiguity",
                        "performance_stutter",
                        "visual_glitch",
                        "audio_feedback",
                        "progression_pacing",
                        "state_bug",
                        "pointer_lock",
                        "delight_highlight",
                    ],
                },
                "severity_guess": {"type": "string", "enum": ["P0", "P1", "P2", "P3", "INFO"]},
                "summary": {"type": "string"},
                "want_video_clip": {"type": "boolean"},
            },
        },
        "next_action": {
            "type": "object",
            "required": ["primitive", "args"],
            "properties": {
                "primitive": {
                    "type": "string",
                    "enum": [
                        "click_norm",
                        "click_text",
                        "look_delta",
                        "walk_steer",
                        "interact_key",
                        "key_sequence",
                        "mouse_action",
                        "wheel",
                        "drive_segment",
                        "type_text",
                        "resize",
                        "wait",
                    ],
                },
                "args": {"type": "object"},
            },
        },
    },
}

UI_AUDIT_SCORECARD_SCHEMA = {
    "type": "object",
    "required": ["screen_id", "screen_name", "scores", "findings", "recommendations"],
    "properties": {
        "screen_id": {"type": "string"},
        "screen_name": {"type": "string"},
        "scores": {
            "type": "object",
            "required": [
                "layout_hierarchy",
                "typography_icon_legibility",
                "clarity_zero_ambiguity",
                "art_style_cohesion",
                "ergonomics_safety",
                "multi_res_resilience",
            ],
            "properties": {
                "layout_hierarchy": {"type": "number", "minimum": 1, "maximum": 10},
                "typography_icon_legibility": {"type": "number", "minimum": 1, "maximum": 10},
                "clarity_zero_ambiguity": {"type": "number", "minimum": 1, "maximum": 10},
                "art_style_cohesion": {"type": "number", "minimum": 1, "maximum": 10},
                "ergonomics_safety": {"type": "number", "minimum": 1, "maximum": 10},
                "multi_res_resilience": {"type": "number", "minimum": 1, "maximum": 10},
            },
        },
        "findings": {"type": "array", "items": {"type": "string"}},
        "recommendations": {"type": "array", "items": {"type": "string"}},
    },
}

TRIAGED_ISSUE_SCHEMA = {
    "type": "object",
    "required": [
        "issue_id",
        "severity",
        "track",
        "category",
        "title",
        "personas",
        "evidence_ids",
        "repro_steps",
        "player_impact",
    ],
    "properties": {
        "issue_id": {"type": "string"},
        "severity": {"type": "string", "enum": ["P0", "P1", "P2", "P3"]},
        "track": {"type": "string", "enum": ["blind_playtest", "ui_metrology", "both"]},
        "category": {"type": "string"},
        "title": {"type": "string"},
        "personas": {"type": "array", "items": {"type": "string"}},
        "evidence_ids": {"type": "array", "items": {"type": "string"}, "minItems": 1},
        "repro_steps": {"type": "array", "items": {"type": "string"}},
        "player_impact": {"type": "string"},
        "metrics": {"type": "object"},
        "root_cause_file_lines": {"type": "array", "items": {"type": "string"}},
        "root_cause_analysis": {"type": "string"},
        "proposed_fix": {"type": "string"},
    },
}
