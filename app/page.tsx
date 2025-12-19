"use client";

import { useQueryState, useQueryStates, parseAsString, parseAsBoolean } from "nuqs";
import { useEffect, useState, useCallback, useRef, Suspense } from "react";

interface Project {
  id: string;
  name?: string;
  worktree?: string;
  time?: { updated?: number };
}

interface Session {
  id: string;
  projectID: string;
  parentID?: string;
  title: string;
  directory?: string;
  time?: { created?: number; updated?: number };
}

interface Part {
  id: string;
  type: string;
  text?: string;
  tool?: string;
  sessionID?: string;
  state?: {
    status?: string;
    input?: Record<string, unknown>;
    output?: string;
    error?: string;
    title?: string;
    metadata?: {
      summary?: Part[];
      exit?: number;
    };
  };
}

interface Message {
  id: string;
  role: string;
  providerID?: string;
  modelID?: string;
  path?: { cwd?: string };
  cost?: number;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
}

interface SearchResult {
  type: "project" | "session" | "content";
  project?: Project;
  session?: Session;
  sessionId?: string;
  projectId?: string;
  match: string;
  role?: string;
  tool?: string;
}

function formatRelativeTime(ts?: number) {
  if (!ts) return "";
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  const hrs = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (hrs < 24) return `${hrs}h ago`;
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

function getProjectName(p: Project) {
  return p.name || p.worktree?.split("/").pop() || p.id.slice(0, 8);
}

export default function Home() {
  return (
    <Suspense fallback={<div className="app"><div className="loading">Loading...</div></div>}>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const [projectId, setProjectId] = useQueryState("project", parseAsString);
  const [search, setSearch] = useQueryState("q", parseAsString);
  // Hide subagents mode: "none" | "list" | "messages" | "both"
  const [hideSubagentsMode, setHideSubagentsMode] = useQueryState(
    "hideSubagents",
    parseAsString.withDefault("none"),
  );
  
  // Computed values for easier usage
  const hideSubagentsInList = hideSubagentsMode === "list" || hideSubagentsMode === "both";
  const hideSubagentsInMessages = hideSubagentsMode === "messages" || hideSubagentsMode === "both";
  
  // Use useQueryStates for navigation params to ensure atomic updates
  const [navState, setNavState] = useQueryStates({
    session: parseAsString,
    part: parseAsString,
    returnPart: parseAsString,
  });
  
  // Destructure for easier access (maintaining backwards compatibility)
  const sessionId = navState.session;
  const jumpedPartId = navState.part;
  const returnPartId = navState.returnPart;

  const [projects, setProjects] = useState<Project[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [messages, setMessages] = useState<{ msg: Message; parts: Part[] }[]>(
    [],
  );
  // Track which session the current messages belong to
  const messagesSessionRef = useRef<string | null>(null);
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [sessionPath, setSessionPath] = useState<Session[]>([]);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [projectsWidth, setProjectsWidth] = useState(200);
  const [sessionsWidth, setSessionsWidth] = useState(280);

  const searchRef = useRef<HTMLInputElement>(null);
  const resizing = useRef<{
    target: "projects" | "sessions";
    startX: number;
    startW: number;
  } | null>(null);
  const prevSessionIdRef = useRef<string | null>(null);

  // Load widths from localStorage on mount
  useEffect(() => {
    const pw = localStorage.getItem("projectsWidth");
    const sw = localStorage.getItem("sessionsWidth");
    if (pw) setProjectsWidth(parseInt(pw));
    if (sw) setSessionsWidth(parseInt(sw));
  }, []);

  // Load projects
  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((d) => setProjects(d.projects || []));
  }, []);

  // Load sessions when project changes
  useEffect(() => {
    if (!projectId) {
      setSessions([]);
      return;
    }
    fetch(`/api/projects/${projectId}/sessions`)
      .then((r) => r.json())
      .then((d) => setSessions(d.sessions || []));
  }, [projectId]);

  // Load session content when session changes
  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      messagesSessionRef.current = null;
      setCurrentSession(null);
      setSessionPath([]);
      return;
    }
    
    // Clear messages immediately when session changes to prevent stale data
    setMessages([]);
    messagesSessionRef.current = null;
    
    fetch(`/api/sessions/${sessionId}`)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch session: ${r.status}`);
        return r.json();
      })
      .then(async (d) => {
        if (d.session) {
          setCurrentSession(d.session);
          if (!projectId && d.session.projectID) {
            setProjectId(d.session.projectID);
          }
          
          // Build hierarchy path (with loop protection)
          const path: Session[] = [];
          const visited = new Set<string>();
          let curr = d.session;
          while (curr.parentID && !visited.has(curr.parentID)) {
            visited.add(curr.parentID);
            const res = await fetch(`/api/sessions/${curr.parentID}`);
            if (!res.ok) break;
            const data = await res.json();
            if (data.session) {
              path.unshift(data.session);
              curr = data.session;
            } else {
              break;
            }
          }
          setSessionPath(path);
        }
      })
      .catch((err) => console.error("Error fetching session:", err));
      
    fetch(`/api/sessions/${sessionId}/messages`)
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch messages: ${r.status}`);
        return r.json();
      })
      .then(async (d) => {
        const msgs = await Promise.all(
          (d.messages || []).map(async (msg: Message) => {
            const partsRes = await fetch(`/api/messages/${msg.id}/parts`);
            if (!partsRes.ok) return { msg, parts: [] };
            const partsData = await partsRes.json();
            return { msg, parts: partsData.parts || [] };
          }),
        );
        // Only update messages if we're still on the same session
        // (handles race condition if user navigates away before fetch completes)
        messagesSessionRef.current = sessionId;
        setMessages(msgs);
      })
      .catch((err) => console.error("Error fetching messages:", err));
  }, [sessionId, projectId, setProjectId]);

  // Handle scroll to part (separate effect to avoid refetching on jumpedPartId change)
  useEffect(() => {
    if (!messages.length) return;
    
    // Ensure messages belong to the current session before processing scroll
    // This prevents race conditions where the scroll effect runs with stale messages
    if (messagesSessionRef.current !== sessionId) {
      return;
    }
    
    const sessionChanged = prevSessionIdRef.current !== sessionId;
    prevSessionIdRef.current = sessionId;
    
    const scrollToTarget = () => {
      const container = document.querySelector(".messages-container");
      if (!container) return false;

      // If we have a returnPartId, try to scroll to it (for back navigation)
      // The part must exist in the current session for this to work
      if (returnPartId) {
        // Check if the returnPartId element exists AND belongs to the current messages
        const isInCurrentMessages = messages.some(({ parts }) => 
          parts.some(p => p.id === returnPartId)
        );
        const el = isInCurrentMessages ? document.getElementById(`part-${returnPartId}`) : null;
        
        if (el && isInCurrentMessages) {
          // Element found in current session - this is a back navigation to parent session
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.add("highlighted-part");
          setTimeout(() => el.classList.remove("highlighted-part"), 2000);
          // Clear the returnPartId after successfully scrolling to it
          setNavState({ returnPart: null });
          return true;
        }
        // If returnPartId element not found in current session, it means we're navigating 
        // to a child session where this part doesn't exist - scroll to top
        container.scrollTo({ top: 0, behavior: "smooth" });
        return true;
      } else if (jumpedPartId) {
        // Direct jump to a specific part (from search etc)
        const el = document.getElementById(`part-${jumpedPartId}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.add("highlighted-part");
          setTimeout(() => el.classList.remove("highlighted-part"), 2000);
          return true;
        }
        return false; // Element not found yet, retry
      } else if (sessionChanged) {
        // Session changed with no target part - scroll to top
        container.scrollTo({ top: 0, behavior: "smooth" });
        return true;
      } else {
        // No session change, no target - do nothing
        return true;
      }
    };

    // Try immediately, then retry with increasing delays if element not found
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    if (!scrollToTarget()) {
      const retryDelays = [50, 150, 300];
      let attempt = 0;
      const retry = () => {
        if (attempt < retryDelays.length && !scrollToTarget()) {
          timeoutId = setTimeout(retry, retryDelays[attempt++]);
        }
      };
      retry();
    }
    
    return () => {
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [messages, jumpedPartId, returnPartId, sessionId, setNavState]);

  // Search
  useEffect(() => {
    if (!search || search.length < 2) {
      setSearchResults([]);
      return;
    }
    const timeout = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(search)}`)
        .then((r) => r.json())
        .then((d) => setSearchResults(d.results || []));
    }, 150);
    return () => clearTimeout(timeout);
  }, [search]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement !== searchRef.current) {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "Escape") {
        setSearchOpen(false);
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Resize handlers
  const startResize = useCallback(
    (target: "projects" | "sessions", e: React.MouseEvent) => {
      e.preventDefault();
      const startW = target === "projects" ? projectsWidth : sessionsWidth;
      resizing.current = { target, startX: e.clientX, startW };

      const onMove = (e: MouseEvent) => {
        if (!resizing.current) return;
        const diff = e.clientX - resizing.current.startX;
        const newW = Math.max(
          120,
          Math.min(500, resizing.current.startW + diff),
        );
        if (resizing.current.target === "projects") {
          setProjectsWidth(newW);
          localStorage.setItem("projectsWidth", String(newW));
        } else {
          setSessionsWidth(newW);
          localStorage.setItem("sessionsWidth", String(newW));
        }
      };
      const onUp = () => {
        resizing.current = null;
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [projectsWidth, sessionsWidth],
  );

  const selectSearchResult = async (r: SearchResult) => {
    setSearchOpen(false);
    setSearch(null);
    if (r.type === "project" && r.project) {
      setProjectId(r.project.id);
      setNavState({ session: null, part: null });
    } else if (r.type === "session" && r.session) {
      setProjectId(r.session.projectID);
      setNavState({ session: r.session.id, part: null });
      // Scroll to top will be handled by the useEffect on sessionId change
    } else if (r.type === "content" && r.sessionId) {
      try {
        const res = await fetch(`/api/sessions/${r.sessionId}`);
        if (!res.ok) throw new Error(`Failed to fetch session: ${res.status}`);
        const data = await res.json();
        if (data.session) {
          setProjectId(data.session.projectID);
          setNavState({ session: r.sessionId, part: null });
          // Scroll to top will be handled by the useEffect on sessionId change
        }
      } catch (err) {
        console.error("Error fetching session for search result:", err);
      }
    }
  };

  const highlightMatch = (text: string, query: string) => {
    if (!query) return text;
    const regex = new RegExp(
      `(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
      "gi",
    );
    return text
      .split(regex)
      .map((part, i) =>
        regex.test(part) ? <mark key={i}>{part}</mark> : part,
      );
  };

  return (
    <div className="app">
      <header className="search-header">
        <div className="search-box">
          <svg
            className="search-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
            />
          </svg>
          <input
            ref={searchRef}
            type="text"
            className="search-input"
            placeholder="Search projects, sessions, content..."
            value={search || ""}
            onChange={(e) => setSearch(e.target.value || null)}
            onFocus={() => setSearchOpen(true)}
          />
          <span className="search-shortcut">/</span>
          {searchOpen && (search?.length ?? 0) >= 2 && (
            <div className="search-results">
              {searchResults.length === 0 ? (
                <div className="search-no-results">No results found</div>
              ) : (
                searchResults.map((r, i) => (
                  <div
                    key={i}
                    className="search-result"
                    onClick={() => selectSearchResult(r)}
                  >
                    <span className={`search-result-type ${r.type}`}>
                      {r.type === "project"
                        ? "Project"
                        : r.type === "session"
                          ? "Session"
                          : r.role === "user"
                            ? "User"
                            : r.tool || "Assistant"}
                    </span>
                    <span className="search-result-match">
                      {highlightMatch(r.match, search || "")}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
        <label className="filter-toggle">
          <span>Hide subagents:</span>
          <select
            value={hideSubagentsMode}
            onChange={(e) => setHideSubagentsMode(e.target.value || null)}
            className="filter-select"
          >
            <option value="none">None</option>
            <option value="list">In session list</option>
            <option value="messages">In messages</option>
            <option value="both">Both</option>
          </select>
        </label>
      </header>

      <div className="container">
        <aside className="sidebar-projects" style={{ width: projectsWidth }}>
          <div className="sidebar-header">
            <h1>Projects</h1>
          </div>
          <div className="sidebar-list">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className={`sidebar-item ${projectId === p.id ? "active" : ""}`}
                  onClick={() => {
                    setProjectId(p.id);
                    setNavState({ session: null, part: null });
                  }}
                >
                  <div className="item-title">{getProjectName(p)}</div>
                  <div className="item-meta">{p.worktree}</div>
                </div>
              ))}
          </div>
        </aside>

        <div
          className="resize-handle"
          onMouseDown={(e) => startResize("projects", e)}
        />

        <aside className="sidebar-sessions" style={{ width: sessionsWidth }}>
          <div className="sidebar-header">
            <h1>Sessions</h1>
          </div>
          <div className="sidebar-list">
            {!projectId ? (
              <div className="empty-state">Select a project</div>
            ) : sessions.length === 0 ? (
              <div className="empty-state">No sessions</div>
            ) : (
              sessions
                .filter((s) => !hideSubagentsInList || !s.parentID)
                .map((s) => (
                <div
                  key={s.id}
                  className={`sidebar-item ${sessionId === s.id ? "active" : ""} ${s.parentID ? "subagent-session" : ""}`}
                  onClick={() => {
                    setNavState({ session: s.id, part: null });
                  }}
                >
                  <div className="item-title">{s.title}</div>
                  <div className="item-meta">
                    {s.parentID && (() => {
                      // Extract subagent type from title like "Task: Description (@explore subagent)"
                      const typeMatch = s.title.match(/@(\w+)\s+subagent\)$/i);
                      const subagentType = typeMatch ? typeMatch[1] : null;
                      return (
                        <span className={`subagent-badge ${subagentType ? `subagent-${subagentType}` : ''}`}>
                          {subagentType ? subagentType.toUpperCase() : 'SUBAGENT'}
                        </span>
                      );
                    })()}
                    {formatRelativeTime(s.time?.updated)}
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        <div
          className="resize-handle"
          onMouseDown={(e) => startResize("sessions", e)}
        />

        <main className="main">
          {!currentSession ? (
            <div className="empty-state">
              <h3>No session selected</h3>
              <p>Choose a session from the sidebar</p>
            </div>
          ) : (
            <>
              <header className="main-header">
                <div className="header-title-row">
                  {currentSession.parentID && (
                    <button
                      className="back-to-parent"
                      onClick={() => {
                        setNavState({ session: currentSession.parentID! });
                      }}
                      title={sessionPath.length > 0 ? `Back to: ${sessionPath[sessionPath.length - 1].title}` : "Back to parent session"}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16">
                        <path
                          fill="currentColor"
                          d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"
                        />
                      </svg>
                      Back
                    </button>
                  )}
                  <h2 title={currentSession.title}>{currentSession.title}</h2>
                </div>
                {sessionPath.length > 0 && (
                  <div className="breadcrumb">
                    {sessionPath.map((s, i) => (
                      <span key={s.id} className="breadcrumb-segment">
                        <span
                          className="breadcrumb-item linkable"
                          onClick={() => setNavState({ session: s.id })}
                        >
                          {s.title}
                        </span>
                        <span className="breadcrumb-separator">/</span>
                      </span>
                    ))}
                    <span className="breadcrumb-current">
                      {currentSession.title}
                    </span>
                  </div>
                )}
                <div className="header-meta">
                  {currentSession.directory && (
                    <span>{currentSession.directory}</span>
                  )}
                  {currentSession.time?.created && (
                    <span>
                      {new Date(currentSession.time.created).toLocaleString()}
                    </span>
                  )}
                </div>
              </header>
              <div className="messages-container">
                <div className="parts">
                  {messages.flatMap(({ msg, parts }) => (
                    <MessageGroup
                      key={msg.id}
                      msg={msg}
                      parts={parts}
                      hideSubagents={hideSubagentsInMessages}
                      onSessionSelect={(sid, returnToPartId) => {
                        // Use setNavState to atomically update all navigation params
                        setNavState({
                          session: sid,
                          // Clear jumped part ID since we're jumping to a new session
                          part: null,
                          // Store the part ID to return to when clicking Back
                          returnPart: returnToPartId || null,
                        });
                      }}
                    />
                  ))}
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function MessageGroup({
  msg,
  parts,
  hideSubagents,
  onSessionSelect,
}: {
  msg: Message;
  parts: Part[];
  hideSubagents: boolean;
  onSessionSelect?: (sessionId: string, partId?: string) => void;
}) {
  const [showRaw, setShowRaw] = useState(false);
  // Filter parts based on subagent toggle
  const filterPart = (p: Part): boolean => {
    if (p.type === "snapshot" || p.type === "patch" || p.type === "step-finish")
      return false;
    if (p.type === "text" && !p.text) return false;
    if (p.tool === "todoread") return false;
    if (
      p.type === "tool" &&
      (p.state?.status === "pending" || p.state?.status === "running")
    )
      return false;
    return true;
  };

  // Check if a part is a subagent task
  const isSubagentTask = (p: Part): boolean => {
    return (
      p.tool === "task" &&
      !!(p.state?.input as Record<string, unknown>)?.subagent_type
    );
  };

  const filteredParts = parts
    .filter(filterPart)
    .filter((p) => !hideSubagents || !isSubagentTask(p));

  return (
    <div className="message-group">
      <div className="message-header">
        <div className="message-meta">
          <span className="message-id">{msg.id}</span>
          {msg.tokens && (
            <div className="token-badge">
              <span className="in">↑ {(msg.tokens.input || 0).toLocaleString()}</span>
              <span className="out">↓ {(msg.tokens.output || 0).toLocaleString()}</span>
              {msg.tokens.reasoning ? (
                <span className="reasoning">💭 {msg.tokens.reasoning.toLocaleString()}</span>
              ) : null}
              {msg.tokens.cache?.read ? (
                <span className="cache">⚡ {msg.tokens.cache.read.toLocaleString()}</span>
              ) : null}
              {msg.cost ? (
                <span className="cost">${msg.cost.toFixed(4)}</span>
              ) : null}
            </div>
          )}
        </div>
        <button
          className={`raw-toggle ${showRaw ? "active" : ""}`}
          onClick={() => setShowRaw(!showRaw)}
          title="Toggle raw data"
        >
          <svg viewBox="0 0 24 24" width="14" height="14">
            <path
              fill="currentColor"
              d="M12.89 3L14.85 3.4L11.11 21L9.15 20.6L12.89 3M19.59 12L16 8.41V5.58L22.42 12L16 18.41V15.58L19.59 12M1.58 12L8 5.58V8.41L4.41 12L8 15.58V18.41L1.58 12Z"
            />
          </svg>
        </button>
      </div>

      {showRaw && (
        <div className="raw-data">
          <pre>{JSON.stringify({ ...msg, parts }, null, 2)}</pre>
        </div>
      )}
      {filteredParts.map((part, i) => (
        <PartRow
          key={`${msg.id}-${i}`}
          part={part}
          message={msg}
          hideSubagents={hideSubagents}
          onSessionSelect={onSessionSelect}
        />
      ))}
    </div>
  );
}

function PartRow({
  part,
  message,
  hideSubagents,
  depth = 0,
  onSessionSelect,
}: {
  part: Part;
  message: Message;
  hideSubagents: boolean;
  depth?: number;
  onSessionSelect?: (sessionId: string, partId?: string) => void;
}) {
  const isUser = message.role === "user";
  const [expanded, setExpanded] = useState(false);
  const [currentSessionId] = useQueryState("session", parseAsString);

  if (part.type === "text") {
    return (
      <div
        id={`part-${part.id}`}
        className="part-row"
        style={{ marginLeft: depth * 24 }}
      >
        <div className="part-decoration">
          <div className="part-icon">{isUser ? "U" : "A"}</div>
        </div>
        <div className="part-content">
          <div className={`message-text ${isUser ? "inverted" : ""}`}>
            <pre>{part.text}</pre>
          </div>
        </div>
      </div>
    );
  }

  if (part.type === "step-start") {
    return (
      <div
        id={`part-${part.id}`}
        className="part-row"
        style={{ marginLeft: depth * 24 }}
      >
        <div className="part-decoration">
          <div className="part-icon">M</div>
        </div>
        <div className="part-content">
          <div className="step-start">
            <span className="provider">{message.providerID}</span>
            <span className="model">{message.modelID}</span>
          </div>
        </div>
      </div>
    );
  }

  if (part.type === "tool") {
    const input = (part.state?.input as Record<string, unknown>) || {};
    const output = part.state?.output || part.state?.error || "";
    const target =
      (input.filePath as string) ||
      (input.path as string) ||
      (input.pattern as string) ||
      (input.url as string) ||
      (input.description as string) ||
      "";

    // Handle task (subagent) tool
    if (part.tool === "task" && input.subagent_type) {
      const summary = part.state?.metadata?.summary || [];
      const hasSubContent = summary.length > 0;
      const toolCount = summary.filter((p: Part) => p.type === "tool").length;

      const inputSessionID = (part.state?.input as any)?.sessionID;
      const metadataSessionID = (part.state?.metadata as any)?.sessionId;
      let sessionID = inputSessionID || metadataSessionID;

      if (!sessionID && output) {
        // Try to find session_id in the output, prioritizing the <task_metadata> block
        const metadataMatch = output.match(
          /<task_metadata>[\s\S]*?session_id:\s*(ses_[a-zA-Z0-9]+)[\s\S]*?<\/task_metadata>/,
        );
        if (metadataMatch) {
          sessionID = metadataMatch[1];
        } else {
          const generalMatch = output.match(/session_id:\s*(ses_[a-zA-Z0-9]+)/);
          if (generalMatch) {
            sessionID = generalMatch[1];
          }
        }
      }

      const showJumpButton = sessionID && sessionID !== currentSessionId;
      return (
        <div
          id={`part-${part.id}`}
          className="part-row subagent-row"
          data-tool={part.tool}
          style={{ marginLeft: depth * 24 }}
        >
          <div className="part-decoration">
            <div className="part-icon subagent">S</div>
          </div>
          <div className="part-content">
            <div
              className={`subagent-header ${hasSubContent ? "expandable" : ""}`}
              onClick={() => hasSubContent && setExpanded(!expanded)}
            >
              <span className="subagent-type">
                {input.subagent_type as string}
              </span>
              <span className="subagent-title">
                {(input.description as string) || part.state?.title}
              </span>
              {toolCount > 0 && (
                <div className="tool-output-badge">
                  <span className="lines">{toolCount} {toolCount === 1 ? "tool" : "tools"}</span>
                </div>
              )}
              {hasSubContent && (
                <span className="expand-icon">{expanded ? "−" : "+"}</span>
              )}
            </div>
            {expanded && hasSubContent && (
              <div className="subagent-content">
                {summary
                  .filter((p: Part) => {
                    if (
                      p.type === "snapshot" ||
                      p.type === "patch" ||
                      p.type === "step-finish"
                    )
                      return false;
                    if (p.type === "text" && !p.text) return false;
                    if (p.tool === "todoread") return false;
                    return true;
                  })
                  .map((subPart: Part, i: number) => (
                    <PartRow
                      key={`${part.id}-sub-${i}`}
                      part={subPart}
                      message={message}
                      hideSubagents={hideSubagents}
                      depth={depth + 1}
                      onSessionSelect={onSessionSelect}
                    />
                  ))}
                {output && (
                  <div
                    className="subagent-output"
                    style={{ marginLeft: (depth + 1) * 24 }}
                  >
                    <details>
                      <summary>Final output</summary>
                      <div className="tool-code">
                        <pre>{output.slice(0, 10000)}</pre>
                      </div>
                    </details>
                  </div>
                )}
              </div>
            )}
            {!expanded && output && (
              <div className="subagent-footer">
                <details>
                  <summary>Show output</summary>
                  <div className="tool-code">
                    <pre>{output.slice(0, 5000)}</pre>
                  </div>
                </details>
                {showJumpButton && onSessionSelect && (
                  <div className="jump-link">
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        // Pass part.id as the return target so Back button can scroll here
                        onSessionSelect(sessionID, part.id);
                      }}
                    >
                      Jump to session →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (part.tool === "todowrite" && input.todos) {
      const todos = input.todos as { status: string; content: string }[];
      return (
        <div
          id={`part-${part.id}`}
          className="part-row"
          data-tool={part.tool}
          style={{ marginLeft: depth * 24 }}
        >
          <div className="part-decoration">
            <div className="part-icon">T</div>
          </div>
          <div className="part-content">
            <div className="tool-title">
              <span className="name">Plan</span>
              {todos.length > 0 && (
                <div className="tool-output-badge">
                  <span className="lines">{todos.length} {todos.length === 1 ? "item" : "items"}</span>
                </div>
              )}
            </div>
            <ul className="todos">
              {todos.map((t, i) => (
                <li key={i} data-status={t.status}>
                  <span />
                  {t.content}
                </li>
              ))}
            </ul>
          </div>
        </div>
      );
    }

    if (part.tool === "bash") {
      const lineCount = output ? output.split("\n").length : 0;
      const exitCode = part.state?.metadata?.exit;
      return (
        <div
          id={`part-${part.id}`}
          className="part-row"
          data-tool={part.tool}
          style={{ marginLeft: depth * 24 }}
        >
          <div className="part-decoration">
            <div className="part-icon">$</div>
          </div>
          <div className="part-content">
            <div className="tool-title">
              <span className="name">bash</span>
              {typeof input.description === "string" && (
                <span className="target">{input.description}</span>
              )}
              {(lineCount > 0 || (exitCode !== undefined && exitCode !== 0)) && (
                <div className="tool-output-badge">
                  {lineCount > 0 && (
                    <span className="lines">{lineCount} {lineCount === 1 ? "line" : "lines"}</span>
                  )}
                  {exitCode !== undefined && exitCode !== 0 && (
                    <span className="exit-code">exit {exitCode}</span>
                  )}
                </div>
              )}
            </div>
            <div className="message-terminal">
              <div className="terminal-header">
                <span>{(input.command as string)?.slice(0, 100)}</span>
              </div>
              <div
                className={`terminal-content ${part.state?.status === "error" ? "error" : ""}`}
              >
                <pre>{output.slice(0, 5000)}</pre>
              </div>
            </div>
          </div>
        </div>
      );
    }

    const lineCount = output ? output.split("\n").length : 0;
    // Contextual label based on tool type
    const getBadgeLabel = () => {
      if (lineCount === 0) return null;
      if (part.tool === "glob") {
        return `${lineCount} ${lineCount === 1 ? "file" : "files"}`;
      }
      if (part.tool === "grep") {
        return `${lineCount} ${lineCount === 1 ? "match" : "matches"}`;
      }
      return `${lineCount} ${lineCount === 1 ? "line" : "lines"}`;
    };
    const badgeLabel = getBadgeLabel();
    return (
      <div
        id={`part-${part.id}`}
        className="part-row"
        data-tool={part.tool}
        style={{ marginLeft: depth * 24 }}
      >
        <div className="part-decoration">
          <div className="part-icon">T</div>
        </div>
        <div className="part-content">
          <div className="tool-title">
            <span className="name">{part.tool}</span>
            {target && <span className="target">{target}</span>}
            {badgeLabel && (
              <div className="tool-output-badge">
                <span className="lines">{badgeLabel}</span>
              </div>
            )}
          </div>
          {output && (
            <details>
              <summary>Show output</summary>
              <div className="tool-code">
                <pre>{output.slice(0, 5000)}</pre>
              </div>
            </details>
          )}
        </div>
      </div>
    );
  }

  return null;
}
