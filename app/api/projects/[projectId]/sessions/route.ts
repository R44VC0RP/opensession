import { NextResponse } from "next/server";
import path from "path";
import { STORAGE_PATH, scanJson } from "@/lib/storage";

interface Session {
  id: string;
  parentID?: string;
  time?: { updated?: number };
}

/**
 * Sort sessions so that subagent sessions appear immediately after their parent session.
 * Parent sessions are sorted by updated time (newest first), and subagents are nested
 * under their parent in the order they were updated.
 */
function sortSessionsWithSubagents(sessions: Session[]): Session[] {
  // Separate parent sessions from subagent sessions
  const parentSessions = sessions.filter((s) => !s.parentID);
  const subagentSessions = sessions.filter((s) => s.parentID);

  // Sort parent sessions by updated time (newest first)
  parentSessions.sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0));

  // Group subagents by parent ID
  const subagentsByParent = new Map<string, Session[]>();
  for (const sub of subagentSessions) {
    const parentId = sub.parentID!;
    if (!subagentsByParent.has(parentId)) {
      subagentsByParent.set(parentId, []);
    }
    subagentsByParent.get(parentId)!.push(sub);
  }

  // Sort subagents within each group by updated time (newest first)
  for (const subs of subagentsByParent.values()) {
    subs.sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0));
  }

  // Build the final list: parent followed by its subagents
  const result: Session[] = [];
  for (const parent of parentSessions) {
    result.push(parent);
    const subs = subagentsByParent.get(parent.id);
    if (subs) {
      result.push(...subs);
    }
  }

  // Add orphan subagents (subagents whose parent is not in this project) at the end
  for (const sub of subagentSessions) {
    if (!parentSessions.find((p) => p.id === sub.parentID)) {
      result.push(sub);
    }
  }

  return result;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const dir = path.join(STORAGE_PATH, "session", projectId);
  const sessions = await scanJson<Session>(dir);
  const sortedSessions = sortSessionsWithSubagents(sessions);
  return NextResponse.json({ sessions: sortedSessions });
}
