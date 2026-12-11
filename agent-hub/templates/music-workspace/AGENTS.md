# Music session instructions for agents

This workspace connects an agent to Bitwig Studio through two MCP servers, `daw` (daw-mcp) and
`audio2score` (audio2score-mcp). The hub only dispatches and gates; it does not duplicate them.
Read [the hub instructions](<__HUB_DIR__/AGENTS.md>) first, and the `AGENTS.md` of daw-mcp for tool limits.

## The loop

1. **Inspect**: `get_daws`, `get_project_info`, `list_tracks`, `batch_list_clips`. Work on a disposable or backed-up project.
2. **Compose**: `batch_create_clips` (always with explicit `trackIndex`/`slotIndex`) then `batch_set_notes`. Read back with `batch_get_notes` and compare: that is the "MIDI is valid" check.
3. **Render** (real time): `master_recording start`, `launch_clip`, wait the clip length plus the release tail, `stop_clip`, `master_recording stop`. The WAV lands in `<project folder>\master-recordings\`.
4. **Analyze**: run `bitwig-agent audio analyze --path=<wav> --mode=loudness|level|onsets|mono_pitch|bands` (offline; needs `uv tool install "bitwig-agent[audio]"`, owner-approved). Never run `bitwig-agent-install`, and do not register bitwig-agent's MCP server: it would duplicate `daw`.
5. **Revise** and repeat. Report what you measured, not what you guess.

Keep three judgements apart: the MIDI is valid, the composition is coherent, and it sounds good. Numbers cover level,
timing, pitch and spectrum. Only the owner can say it sounds good; ask for a listen before declaring it done.

## Approvals

`.claude/settings.json` lets the safe tools run and makes these ask the owner first: `batch_delete_clips`,
`batch_delete_tracks`, `delete_device`, `batch_clear_notes`, `save_project`. Dispatch with `permission: "ask"` and
`background: true` so the hub holds the request (`job_status`, then `permission_answer`). Also ask before
`batch_create_clips` with `overwrite: true`, and before touching a project that is not disposable. Unlisted tools use
the client's default (ask).

## Limits to remember

- Launcher clips only: no arrangement through the public Bitwig API. `save_project` and `master_recording` report "requested", not "done".
- One writer per Bitwig session: do not run two agents against the same project.
- Never widen a consent grant to make something work; ask.
