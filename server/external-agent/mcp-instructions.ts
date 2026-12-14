import type { McpToolExposureMode } from './mcp-tool-exposure.ts';

export function mcpServerInstructions(
  skillBaseline: string,
  exposureMode: McpToolExposureMode,
): string {
  return [
    `OpenChatCut external skill baseline: ${skillBaseline}. Update with npx skills update openchatcut when the installed skill is older.`,
    'Bind this MCP transport with target_project before editing. A connected browser is preferred; an existing stored project can use the offline fallback when no browser owns it.',
    'If a browser editor refresh makes the binding stale, keep this MCP transport and call target_project with the same project id. The old draft is not automatically adopted; recover it explicitly or start a new edit session.',
    'The target response and openchatcut_status report bindingMode. Offline bindings expose only server-direct data tools and require approvalMode="auto".',
    exposureMode === 'claude-code'
      ? 'OpenChatCut provides project and timeline reads, editing sessions, captions, media, generation and export. Use Claude Code native ToolSearch to discover editor tools whose schemas are not loaded. After load_skill, discover any listed tools you still need; activatedTools alone does not load their schemas in Claude Code.'
      : exposureMode === 'progressive'
        ? 'This client negotiated progressive tool exposure. Call ToolSearch for list_edit_sessions and recover_edit_session before browser session recovery; tools/list_changed is sent when the visible set grows.'
        : 'This client uses the compatibility tool surface. All currently available tools are listed.',
    'For screenplay production, use a new unbound transport: list_script_projects, read_chapter_context, submit_chapter_storyboard. Submit only a proposal; the user imports and approves it in the production screen. Then bind a new session to the assembled video project for custom motion graphics and timeline editing.',
    'Before choosing media, use inspect_chapter_media to see actual images and video samples; record relevant observations with submit_media_visual_review. Do not infer unseen footage, authenticity or identity from samples alone. For assembled edits use native view_timeline_frames and view_asset_frames; inspect intro, midpoint, outro and critical transitions before reporting visual quality. Fix issues through the existing edit session and re-render frames.',
    'Chapter QA: read_chapter_review in an unbound session, then inspect the linked editor via view_timeline_frames in a bound edit session. Correct technical and visual findings using native undoable edits, preview again, commit using review_edit_session, then reread the committed revision and submit_chapter_review. Repeat up to three correction passes per request; report remaining issues, never mark user approval or fabricate sampled frames/audio checks. User approves the final revision in production UI.',
    'Sound direction: read chapter audioAssets and soundToken; submit_chapter_sound_plan with deliberate music, ambience, effects, source offsets, fades and silence intervals. Use only approved assets with known duration. Preserve voice intelligibility, avoid repetitive effects, and never claim an audible review from still images. After assembly use native audio controls and verify playback with the user.',
    'Motion graphics: the library is optional. Follow the chapter motionCreationMode, and create original Remotion scenes using create_motion_graphic_from_code when it improves the narration. Use editable props, native preview and review tools. Resolve MOTION PENDENTE timeline markers; a placeholder is not a completed scene. Never treat a generated draft as user-approved. For reusable approved clips, the user can save a motion from the production screen. Do not force a template.',
    'Call begin_edit_session first, pass editSessionId to every editor tool, then call review_edit_session. Do not claim success until status is applied.',
    'Manual approval and visual/canvas inspection, generation, upload, network, preset, render, and export tools require opening the returned editorUrl.',
    'Offline review atomically commits the complete draft. A browser takeover or stored-project change makes the session stale with no partial edit.',
    'If the original MCP owner disconnects, call list_edit_sessions and recover_edit_session. Terminal stale, cancelled, or failed sessions cannot be reused; start a new edit session.',
  ].join(' ');
}
