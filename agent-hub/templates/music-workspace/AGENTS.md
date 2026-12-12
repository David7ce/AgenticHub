# Music session instructions for agents

This workspace connects an agent to Bitwig Studio through two MCP servers, `daw` (daw-mcp) and
`audio2score` (audio2score-mcp). The hub only dispatches and gates; it does not duplicate them.
Read [the hub instructions](<__HUB_DIR__/AGENTS.md>) first, and the `AGENTS.md` of daw-mcp for tool limits.

## The loop

1. **Inspect**: `get_daws`, `get_project_info`, `list_tracks`, `batch_list_clips`. Work on a disposable or backed-up project (check `projectName`). `isMasterRecording` must be `false`.
2. **Compose**: `batch_create_clips` (always with explicit `trackIndex`/`slotIndex`) then `batch_set_notes`. Read back with `batch_get_notes` and compare: that is the "MIDI is valid" check.
3. **Render** (real time): `master_recording start`, confirm `isMasterRecording: true`, `launch_clip`, wait, `stop_clip`, wait, `master_recording stop`, confirm `isMasterRecording: false` (timing below). The WAV lands in `<project folder>\master-recordings\`.
4. **Analyze**: find the newest WAV by listing `<project folder>\master-recordings\` (read-only; allowed), then run `bitwig-agent audio analyze --path=<wav> --mode=loudness|level|onsets|mono_pitch|bands` (offline; needs `uv tool install "bitwig-agent[audio]"`, owner-approved). Never run `bitwig-agent-install`, and do not register bitwig-agent's MCP server: it would duplicate `daw`.
5. **Revise** and repeat. Report what you measured, not what you guess.

Keep three judgements apart: the MIDI is valid, the composition is coherent, and it sounds good. Numbers cover level,
timing, pitch and spectrum. Only the owner can say it sounds good; ask for a listen before declaring it done.

## Approvals

Two layers; only the second was observed working under the hub:

1. `.claude/settings.json` lists the safe tools to allow and makes `batch_delete_clips`, `batch_delete_tracks`,
   `delete_device`, `batch_clear_notes` and `save_project` ask first. It should apply to a Claude Code session opened
   directly in this folder (not tested here).
2. **Dispatched through the hub, every `daw` tool call is held for the owner** (observed 2026-12-11: even
   `get_project_info` and `list_tracks` were held; the allow list was not applied). Dispatch with
   `permission: "ask"` and `background: true`; the hub shows each request in `job_status` with a `requestId`,
   and `permission_answer` (`allow_once` or `reject`) releases it. The policy therefore lives in whoever answers:
   approve the read and compose tools freely, and look closely at deletes, clears and saves.

Also ask before `batch_create_clips` with `overwrite: true`, and before touching a project that is not disposable.
A hub job dies with the hub MCP process that started it: keep that process alive until the job ends.

## Limits to remember

- Waiting during a render: do not run shell commands such as `sleep` (they are refused). Call `get_project_info` again and read `playbackPosition` (beats; the first read after `launch_clip` can be stale). Call `stop_clip` on the first read past the last 5 beats of the clip (beat 27 of 32): a call can take about 2 beats to arrive, and a late one lets the clip loop again. Stop the recording about 4 beats after the clip's end.
- Launcher clips only: no arrangement through the public Bitwig API. `save_project` and `master_recording` report "requested", not "done"; confirm a recording with `isMasterRecording`.
- One writer per Bitwig session: do not run two agents against the same project.
- Never widen a consent grant to make something work; ask.
