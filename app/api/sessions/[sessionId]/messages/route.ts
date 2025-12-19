import { NextResponse } from "next/server";
import path from "path";
import { STORAGE_PATH, scanJson } from "@/lib/storage";

interface Message {
  id: string;
  time?: { created?: number };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const { sessionId } = await params;
  const dir = path.join(STORAGE_PATH, "message", sessionId);
  const messages = await scanJson<Message>(dir);
  messages.sort((a, b) => {
    const aTime = a.time?.created;
    const bTime = b.time?.created;
    // If both have timestamps, compare by time
    if (aTime !== undefined && bTime !== undefined) {
      return aTime - bTime;
    }
    // If neither has timestamp, fall back to id comparison
    if (aTime === undefined && bTime === undefined) {
      return (a.id || "").localeCompare(b.id || "");
    }
    // If only one has timestamp, prefer the one with timestamp first
    return aTime !== undefined ? -1 : 1;
  });
  return NextResponse.json({ messages });
}
