"use client";

import { useEffect, useRef, useState } from "react";
import {
  Code2,
  Eye,
  Inbox,
  Maximize2,
  Minimize2,
  Monitor,
  Pencil,
  Redo2,
  RefreshCw,
  Sparkles,
  Smartphone,
  Tablet,
  Undo2,
  Wrench,
} from "lucide-react";
import { buildPreviewDoc } from "@/lib/previewDoc";
import { sameFiles } from "@/lib/versions";
import EditBar, { type Selection } from "./EditBar";
import { styleKey } from "@/lib/previewKey";
import { isReviewShot, layoutFixPrompt, reviewFindings, visualReviewPrompt, type ProbeAt } from "@/lib/review";
import { setThumb } from "@/lib/thumb";
import CodeView from "./CodeView";
import ThemePanel from "./ThemePanel";
import { listRoutes } from "@/lib/routes";
import SitePanel from "./SitePanel";
import SectionsPanel from "./SectionsPanel";
import HealthPanel from "./HealthPanel";
import type { Probe } from "@/lib/health";
import type { SiteSettings } from "@/lib/site";
import SubmissionsPanel from "./SubmissionsPanel";
import BuildingWireframe from "./BuildingWireframe";
import { addSubmission } from "@/lib/submissions";
import type { Theme } from "@/lib/theme";

const DEVICES = {
  desktop: { label: "Desktop", width: "100%", Icon: Monitor },
  tablet: { label: "Tablet (768px)", width: "768px", Icon: Tablet },
  mobile: { label: "Mobile (390px)", width: "390px", Icon: Smartphone },
} as const;

/** Width of the virtual desktop used for the design review (a common laptop screen). */
const REVIEW_VIEWPORT = 1440;

const MAX_APP_DATA = 1_000_000; // chars of persisted app data per project

const appDataKey = (id: string) => `lovable-clone:appdata:${id}`;

function readAppData(id: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(appDataKey(id)) || "{}");
  } catch {
    return {};
  }
}

export default function Preview({
  files,
  projectId,
  onFix,
  onSourceEdit,
  onRuntimeError,
  onThemeChange,
  onSiteChange,
  onFilesChange,
  onAskAI,
  projectName,
  focusMode,
  onToggleFocus,
  building,
  reviewTick,
  editDisabled,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  files: Record<string, string>;
  projectId: string;
  /** Called with the runtime error text when the user clicks "Fix with AI". */
  onFix?: (error: string) => void;
  /** Called when a visual edit changed a source file. */
  onSourceEdit?: (path: string, source: string) => void;
  /** Called whenever the running preview reports an error (used for the automatic fix loop). */
  onRuntimeError?: (error: string) => void;
  /** Called when the user changes the site theme (brand color / fonts). */
  onThemeChange?: (theme: Theme) => void;
  /** Called when SEO / WhatsApp settings change. */
  onSiteChange?: (site: SiteSettings) => void;
  /** Called with the whole new file set when sections are reordered, hidden, removed or added. */
  onFilesChange?: (files: Record<string, string>) => void;
  /** Sends a request to the AI as if the user had typed it (used by the health report). */
  onAskAI?: (prompt: string, images?: string[], label?: string) => void;
  projectName?: string;
  /** Full preview mode (chat and top bar hidden). */
  focusMode?: boolean;
  onToggleFocus?: () => void;
  /** True while the AI is generating: shows the building animation. */
  building?: boolean;
  /** Increase to ask for one automatic visual review of the finished site (see lib/review.ts). */
  reviewTick?: number;
  editDisabled?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // During a design review the page is laid out at a wide desktop width, whatever the size of the editor pane.
  const [wide, setWide] = useState(false);
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  // The device the USER picked. Health and review temporarily switch the preview (to a phone, to a wide desktop) and put
  // this one back; reading the state instead would restore a temporary one when two runs follow each other.
  const userDevice = useRef<keyof typeof DEVICES>("desktop");
  const [nonce, setNonce] = useState(0);
  const [subTick, setSubTick] = useState(0); // bumps when a form submission arrives
  // True when the current AI run started from an empty project (the very first build).
  const [initialBuild, setInitialBuild] = useState(false);
  const wasBuilding = useRef(false);
  // The iframe needs a few seconds to compile and load packages. Until it first reports in,
  // show the loading skeleton instead of a blank white page.
  const [everReady, setEverReady] = useState(false);
  useEffect(() => {
    const hasFiles = Object.keys(files).length > 0;
    if (everReady || !hasFiles || building) return;
    const t = setTimeout(() => setEverReady(true), 25000); // never hide the site forever
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everReady, files, building]);
  // Packages load from the network: say so when it takes a while, and offer a reload.
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    setSlowLoad(false);
    if (everReady || building || Object.keys(files).length === 0) return;
    const t = setTimeout(() => setSlowLoad(true), 12000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everReady, building, nonce]);
  const thumbTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(thumbTimer.current), []);
  const onRuntimeErrorRef = useRef(onRuntimeError);
  onRuntimeErrorRef.current = onRuntimeError;
  const undoRef = useRef(onUndo);
  const redoRef = useRef(onRedo);
  undoRef.current = onUndo;
  redoRef.current = onRedo;
  const [tab, setTab] = useState<"preview" | "code" | "data">("preview");
  const [doc, setDoc] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [sel, setSel] = useState<Selection | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const paths = Object.keys(files);
  const routes = listRoutes(files["/App.js"] ?? "");
  const current = selected && selected in files ? selected : paths[0];

  // What the iframe currently has, so visual edits (already applied in the DOM)
  // don't trigger a reload when they flow back in through `files`.
  const built = useRef<Record<string, string> | null>(null);
  const editModeRef = useRef(false);
  const pendingSelect = useRef<string | null>(null);
  const onSourceEditRef = useRef(onSourceEdit);
  onSourceEditRef.current = onSourceEdit;
  editModeRef.current = editMode && !editDisabled;

  const post = (msg: object) => frame.current?.contentWindow?.postMessage(msg, "*");

  // Health report: measure the running preview at phone width, then restore the device.
  const runProbe = async (): Promise<Probe | null> => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const before = userDevice.current;
    setDevice("mobile");
    await sleep(1100); // let the narrower layout settle
    const id = Math.random().toString(36).slice(2);
    const result = await new Promise<Probe | null>((resolve) => {
      const done = (v: Probe | null) => {
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve(v);
      };
      const onMsg = (e: MessageEvent) => {
        if (e.source === frame.current?.contentWindow && e.data?.type === "health-result" && e.data.id === id) done(e.data.probe);
      };
      const timer = setTimeout(() => done(null), 5000);
      window.addEventListener("message", onMsg);
      post({ type: "health", id });
    });
    setDevice(before);
    return result;
  };

  // Visual review: screenshot the whole page at desktop width, then at phone width, then restore the device.
  // Measures the live page as it is now (see probe() in lib/previewDoc.ts); null if it does not answer.
  const measure = (): Promise<Probe | null> =>
    new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const done = (v: Probe | null) => {
        clearTimeout(timer);
        window.removeEventListener("message", onMsg);
        resolve(v);
      };
      const onMsg = (e: MessageEvent) => {
        if (e.source === frame.current?.contentWindow && e.data?.type === "health-result" && e.data.id === id) done(e.data.probe);
      };
      const timer = setTimeout(() => done(null), 5000);
      window.addEventListener("message", onMsg);
      post({ type: "health", id });
    });

  const captureReview = async (): Promise<{ shots: string[]; findings: string }> => {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const before = userDevice.current;
    const shoot = (): Promise<string | null> =>
      new Promise((resolve) => {
        const id = Math.random().toString(36).slice(2);
        const done = (v: string | null) => {
          clearTimeout(timer);
          window.removeEventListener("message", onMsg);
          resolve(v);
        };
        const onMsg = (e: MessageEvent) => {
          if (e.source !== frame.current?.contentWindow || e.data?.type !== "review-shot" || e.data.id !== id) return;
          done(isReviewShot(e.data.data) ? e.data.data : null);
        };
        const timer = setTimeout(() => done(null), 60000);
        window.addEventListener("message", onMsg);
        post({ type: "capture", mode: "review", id });
      });
    const shots: string[] = [];
    const probes: ProbeAt[] = [];
    try {
      setWide(true);
      await sleep(1100);
      const a = await shoot(); // first: the screenshot reveals every animated section, so the measurement sees all of them
      if (a) shots.push(a);
      probes.push({ label: "desktop", probe: await measure() });
      setWide(false);
      setDevice("mobile");
      await sleep(1100);
      const b = await shoot();
      if (b) shots.push(b);
      probes.push({ label: "phone", probe: await measure() });
    } finally {
      setWide(false);
      setDevice(before);
    }
    return { shots, findings: reviewFindings(probes) };
  };

  // Automatic visual review: once the page is the final version, screenshot it (desktop, then phone)
  // and let the AI fix layout problems. Skipped when the preview is not on screen.
  const reviewRefs = useRef({ captureReview, onAskAI, tab });
  reviewRefs.current = { captureReview, onAskAI, tab };
  const [reviewNote, setReviewNote] = useState<string | null>(null);
  const reviewing = useRef(false);
  const lastReviewTick = useRef(reviewTick ?? 0);
  useEffect(() => {
    if (!reviewTick || reviewTick === lastReviewTick.current) return;
    lastReviewTick.current = reviewTick;
    let cancelled = false;
    reviewing.current = true;
    (async () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 40 && !cancelled && !(readyRef.current && !buildingRef.current); i++) await sleep(1000);
      await sleep(3500); // let the last hot update settle
      if (cancelled || buildingRef.current || reviewRefs.current.tab !== "preview") return;
      if ((frame.current?.getBoundingClientRect().width ?? 0) < 200) return; // hidden (for example on a phone's chat pane)
      setReviewNote("Taking screenshots for the design review...");
      let { shots, findings } = await reviewRefs.current.captureReview();
      if (!shots.length && !cancelled) ({ shots, findings } = await reviewRefs.current.captureReview()); // once more, in case the first try timed out
      if (cancelled || buildingRef.current) return setReviewNote(null);
      if (!shots.length) {
        setReviewNote("Design review skipped: the screenshots could not be taken.");
        setTimeout(() => setReviewNote(null), 8000);
        return;
      }
      setReviewNote(null);
      reviewRefs.current.onAskAI?.(
        visualReviewPrompt(shots.length, findings),
        shots,
        "Automatic visual review of the finished site (screenshots attached)"
      );
    })().finally(() => {
      reviewing.current = false;
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewTick]);
  const [layoutIssues, setLayoutIssues] = useState("");
  const layoutRefs = useRef({ measure, tab, device });
  layoutRefs.current = { measure, tab, device };
  const wasRunning = useRef(false);
  useEffect(() => {
    if (building) {
      wasRunning.current = true;
      setLayoutIssues("");
      return;
    }
    if (!wasRunning.current) return;
    wasRunning.current = false;
    // Give the final update (and the one reload after a first build) time to settle, then wait until the page is up.
    let cancelled = false;
    (async () => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      await sleep(5000);
      for (let i = 0; i < 25 && !cancelled && !readyRef.current; i++) await sleep(1000);
      await sleep(2000);
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        const { tab, device } = layoutRefs.current;
        if (reviewing.current || tab !== "preview" || (frame.current?.getBoundingClientRect().width ?? 0) < 200) return;
        const probe = await layoutRefs.current.measure();
        if (cancelled || reviewing.current) return;
        if (probe) return setLayoutIssues(reviewFindings([{ label: device === "mobile" ? "phone" : device, probe }]));
        await sleep(4000); // the page did not answer yet
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [building]);

  // Remember whether a run started on an empty project; clear it when the run ends.
  useEffect(() => {
    if (building && !wasBuilding.current) {
      setInitialBuild(paths.length === 0);
      // Start loading Tailwind, Babel and React now, while the AI is still writing, so finished sections can appear at once.
      if (paths.length === 0 && !built.current) {
        built.current = {};
        readyRef.current = false;
        shellAt.current = Date.now();
        docKey.current = styleKey({});
        setDoc(buildPreviewDoc({}, readAppData(projectId), true));
      }
    }
    if (!building) setInitialBuild(false);
    if (!building && wasBuilding.current) {
      built.current = null; // one more update without the placeholders
      endHot.current = true;
    }
    wasBuilding.current = !!building;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [building]);

  // Rebuild the preview document at most every 400ms. The timer is not reset by new chunks while
  // the AI streams, otherwise a steady stream of tokens would postpone the rebuild forever.
  const [route, setRoute] = useState("/");
  const readyRef = useRef(false);
  const shellAt = useRef(0);
  const endHot = useRef(false);
  const docKey = useRef(""); // styleKey of the page that is loaded (see lib/previewKey.ts)
  const buildingRef = useRef(building);
  buildingRef.current = building;
  const latestFiles = useRef(files);
  latestFiles.current = files;
  const rebuildTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!paths.length) return;
    if (built.current && sameFiles(files, built.current)) return;
    if (rebuildTimer.current) return;
    const fire = () => {
      rebuildTimer.current = null;
      const f = latestFiles.current;
      if (built.current && sameFiles(f, built.current)) return;
      // The empty page started at the beginning of the build is still loading its libraries: wait for it instead of reloading.
      if (buildingRef.current && shellAt.current && !readyRef.current && Date.now() - shellAt.current < 30000) {
        rebuildTimer.current = setTimeout(fire, 500);
        return;
      }
      built.current = f;
      // While the AI writes (and for the final update) swap the files inside the running page instead of reloading it.
      // The final update normally swaps files in place, unless the theme or language changed since the page was
      // started: the Tailwind config, fonts and <html lang> are baked into the page, so reload it once.
      const styleChanged = styleKey(f) !== docKey.current;
      if ((buildingRef.current || (endHot.current && !styleChanged)) && readyRef.current && frame.current?.contentWindow) {
        endHot.current = false;
        post({ type: "hot", files: f, partial: !!buildingRef.current });
        return;
      }
      endHot.current = false;
      readyRef.current = false;
      shellAt.current = 0;
      setError(null);
      setSel(null);
      docKey.current = styleKey(f);
      setDoc(buildPreviewDoc(f, readAppData(projectId), !!buildingRef.current));
    };
    rebuildTimer.current = setTimeout(fire, 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, building]);
  useEffect(() => () => { if (rebuildTimer.current) clearTimeout(rebuildTimer.current); rebuildTimer.current = null; }, []);

  useEffect(() => {
    post({ type: "mode", on: editMode && !editDisabled });
    if (!editMode || editDisabled) setSel(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editMode, editDisabled]);

  // Ctrl/Cmd+Z and Ctrl+Shift+Z / Ctrl+Y when focus is on the page (not in a text field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" || k === "y") {
        e.preventDefault();
        (k === "y" || e.shiftKey ? redoRef : undoRef).current?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      // Only trust messages from our own preview iframe.
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data;
      if (d?.type === "preview-shell") readyRef.current = true;
      if (d?.type === "route" && typeof d.path === "string") setRoute(d.path);
      if (d?.type === "preview-ready") {
        readyRef.current = true;
        setError(null);
      }
      if (d?.type === "preview-ready" || d?.type === "preview-error") setEverReady(true);
      if (d?.type === "thumbnail") setThumb(projectId, d.data);
      if (d?.type === "preview-ready") {
        // A few seconds after the page settles (and never while the AI is writing), refresh the card thumbnail.
        clearTimeout(thumbTimer.current);
        thumbTimer.current = setTimeout(() => {
          if (!buildingRef.current) post({ type: "capture" });
        }, 4000);
      }
      if (d?.type === "preview-ready") {
        post({ type: "mode", on: editModeRef.current });
        // After an insert, the preview reloads; re-select the element that was just added.
        if (pendingSelect.current) {
          post({ type: "selectId", id: pendingSelect.current });
          pendingSelect.current = null;
        }
      }
      if (d?.type === "select") setSel(d.id ? (d as Selection) : null);
      if (d?.type === "edit-error") setNotice(String(d.message));
      if (d?.type === "form-submit" && typeof d.name === "string") {
        const payload = d.data && typeof d.data === "object" ? d.data : {};
        if (JSON.stringify(payload).length > 10_000) {
          post({ type: "submit-result", id: d.id, ok: false });
        } else {
          addSubmission(projectId, d.name.slice(0, 40) || "form", payload as Record<string, unknown>)
            .then((ok) => post({ type: "submit-result", id: d.id, ok }))
            .then(() => setSubTick((n) => n + 1));
        }
      }
      if (d?.type === "shortcut") (d.name === "redo" ? redoRef : undoRef).current?.();
      if (d?.type === "source-update" && typeof d.path === "string" && typeof d.source === "string") {
        if (typeof d.selectId === "string") pendingSelect.current = d.selectId;
        // `reload` edits (e.g. delete) shift element ids, so let the preview rebuild.
        if (!d.reload) built.current = { ...(built.current ?? {}), [d.path]: d.source };
        onSourceEditRef.current?.(d.path, d.source);
      }
      if (e.data?.type === "preview-error") {
        setError(String(e.data.message));
        onRuntimeErrorRef.current?.(String(e.data.message));
      }
      if (e.data?.type === "storage-sync" && e.data.data && typeof e.data.data === "object") {
        const json = JSON.stringify(e.data.data);
        if (json.length > MAX_APP_DATA) return;
        try {
          localStorage.setItem(appDataKey(projectId), json);
        } catch {}
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [projectId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 bg-[#0a0a10] px-3 py-2">
        <div className="seg" role="tablist" aria-label="View">
          {(
            [
              ["preview", Eye, "Preview"],
              ["code", Code2, "Code"],
              ["data", Inbox, "Data"],
            ] as const
          ).map(([id, Icon, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} data-active={tab === id} className="seg-btn">
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        {tab === "preview" && routes.length > 1 && (
          <>
          {(
            <select
              value={routes.includes(route) ? route : ""}
              onChange={(e) => {
                setRoute(e.target.value);
                post({ type: "goto", path: e.target.value });
              }}
              title="Page shown in the preview"
              aria-label="Page shown in the preview"
              className="field h-8 w-auto py-0 text-xs"
            >
              {!routes.includes(route) && <option value="">{route}</option>}
              {routes.map((r) => (
                <option key={r} value={r}>
                  {r === "/" ? "Home page" : r}
                </option>
              ))}
            </select>
          )}
          </>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <div className="flex items-center">
            <button onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className="icon-btn">
              <Undo2 size={15} />
            </button>
            <button onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className="icon-btn">
              <Redo2 size={15} />
            </button>
          </div>
          {tab === "preview" && (
            <>
              <div className="seg" role="group" aria-label="Preview size">
                {(Object.keys(DEVICES) as (keyof typeof DEVICES)[]).map((k) => {
                  const { Icon, label } = DEVICES[k];
                  return (
                    <button key={k} onClick={() => {
                        userDevice.current = k;
                        setDevice(k);
                      }} title={label} aria-label={label} aria-pressed={device === k} data-active={device === k} className="seg-btn px-2">
                      <Icon size={15} />
                    </button>
                  );
                })}
              </div>
              <button onClick={() => setNonce((n) => n + 1)} title="Reload preview" aria-label="Reload preview" className="icon-btn">
                <RefreshCw size={14} />
              </button>
            </>
          )}
          {onToggleFocus && (
            <button
              onClick={onToggleFocus}
              title={focusMode ? "Exit full preview (Esc)" : "Full preview"}
              aria-label={focusMode ? "Exit full preview" : "Full preview"}
              aria-pressed={!!focusMode}
              className={`icon-btn ${focusMode ? "bg-violet-500/25 text-violet-100" : ""}`}
            >
              {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          )}
        </div>
        {/* While the AI is still writing, files are incomplete and errors are expected: only report one once the build is over. */}
        {error && !building && (
          <div className="ml-3 flex items-center gap-2">
            <span className="text-xs text-red-400">Error in preview</span>
            {onFix && (
              <button
                onClick={() => {
                  onFix(error.slice(0, 1500));
                  setError(null);
                }}
                className="flex items-center gap-1.5 rounded-md bg-red-500/20 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-500/30"
              >
                <Wrench size={12} /> Fix with AI
              </button>
            )}
          </div>
        )}
      </div>

      {tab === "preview" && paths.length > 0 && (
        <div className="tools border-b border-white/[.08] bg-[#0a0a10] px-3 pb-2">
          <div role="toolbar" aria-label="Design tools" className="flex flex-wrap items-center gap-1.5">
        {tab === "preview" && paths.length > 0 && (
          <button
            onClick={() => setEditMode((v) => !v)}
            disabled={editDisabled}
            title={editDisabled ? "Wait for the AI to finish" : "Edit the page visually"}
            aria-label="Edit the page visually"
            aria-pressed={editMode && !editDisabled}
            className="tool-btn"
            data-open={editMode && !editDisabled}
          >
            <Pencil size={14} /> <span className="tool-label">Edit</span>
          </button>
        )}
        {tab === "preview" && paths.length > 0 && onThemeChange && (
          <div>
            <ThemePanel files={files} onChange={onThemeChange} onAskAI={onAskAI} />
          </div>
        )}
        {tab === "preview" && paths.length > 0 && onFilesChange && !editDisabled && (
          <SectionsPanel files={files} onFilesChange={onFilesChange} onAskAI={onAskAI} />
        )}
        {tab === "preview" && paths.length > 0 && onSiteChange && (
          <SitePanel files={files} projectName={projectName ?? ""} onChange={onSiteChange} onAskAI={onAskAI} />
        )}
        {tab === "preview" && paths.length > 0 && onAskAI && !editDisabled && (
          <HealthPanel files={files} runProbe={runProbe} captureReview={captureReview} onAskAI={onAskAI} />
        )}
          </div>
        </div>
      )}

      {editMode && !editDisabled && tab === "preview" && paths.length > 0 && (
        <EditBar
          sel={sel}
          notice={notice}
          onText={(text) => post({ type: "setText", text })}
          onStyle={(op, value) => post({ type: "style", op, value })}
          onImage={(src) => post({ type: "setSrc", src })}
          onDelete={() => post({ type: "delete" })}
          onDuplicate={() => post({ type: "duplicate" })}
          onInsert={(kind, where) => post({ type: "insert", kind, where })}
        />
      )}

      <div className="relative min-h-0 flex-1">
        {/* First build: keep the wireframe on top until the site is complete. Files arrive one by one
            and the page cannot render until they all exist, which would otherwise flash a blank page. */}
        {(paths.length > 0 || building) && tab === "preview" && (!everReady || (building && !!error)) && (
          <div className="absolute inset-0 z-20">
            <BuildingWireframe label={building ? "Designing and writing your site" : "Loading your preview"} />
            {slowLoad && !building && (
              <div role="status" className="absolute inset-x-0 bottom-4 flex items-center justify-center gap-2 text-xs text-white/70">
                Taking longer than usual (packages load from the internet).
                <button onClick={() => setNonce((n) => n + 1)} className="btn-ghost h-7 px-2.5 text-xs">
                  <RefreshCw size={12} /> Reload
                </button>
              </div>
            )}
          </div>
        )}
        {layoutIssues && !building && !reviewNote && tab === "preview" && onAskAI && !editDisabled && (
          <div role="status" className="rise absolute inset-x-3 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-24px)] flex-wrap items-center justify-center gap-2 rounded-2xl border border-amber-400/40 bg-[#14110a]/95 px-3 py-2 text-xs text-amber-100 shadow-lg backdrop-blur">
            <span title={layoutIssues}>
              {layoutIssues.split("\n").length === 1 ? "1 layout problem" : `${layoutIssues.split("\n").length} layout problems`} found on the page
            </span>
            <button
              onClick={() => {
                const found = layoutIssues;
                setLayoutIssues("");
                onAskAI(layoutFixPrompt(found), [], "Fix the layout problems found on the page");
              }}
              className="btn-primary h-7 px-3 text-xs"
            >
              <Wrench size={12} /> Fix with AI
            </button>
            <button onClick={() => setLayoutIssues("")} aria-label="Dismiss layout problems" className="rounded-md px-2 py-1 text-amber-100/70 hover:bg-white/10">
              Dismiss
            </button>
          </div>
        )}
        {reviewNote && tab === "preview" && (
          <div role="status" className="rise pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-[#0d0d14]/90 px-3 py-1 text-xs text-violet-100 shadow-lg backdrop-blur">
            <Sparkles size={12} className="animate-pulse" /> {reviewNote}
          </div>
        )}
        {/* While the AI works on an existing site: a moving bar and a small status pill */}
        {building && everReady && paths.length > 0 && tab === "preview" && (
          <>
            <div className="progress-indeterminate absolute inset-x-0 top-0 z-20 !rounded-none" />
            <div className="rise pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-[#0d0d14]/90 px-3 py-1 text-xs text-violet-100 shadow-lg backdrop-blur">
              <Sparkles size={12} className="animate-pulse" /> AI is updating your site
            </div>
          </>
        )}
        {!paths.length && !(building && doc) ? (
          building ? (
            <BuildingWireframe />
          ) : (
            <div className="flex h-full items-center justify-center text-white/60">Your app will appear here.</div>
          )
        ) : (
          <>
            <div
              className="flex h-full justify-center overflow-auto bg-neutral-900"
              style={{ display: tab === "preview" ? "flex" : "none" }}
            >
              <iframe
                ref={frame}
                title="Preview"
                srcDoc={nonce ? `${doc}<!--${nonce}-->` : doc}
                sandbox="allow-scripts allow-forms allow-modals allow-popups"
                className="h-full border-0 bg-white"
                style={wide ? { width: REVIEW_VIEWPORT, maxWidth: "none", flexShrink: 0 } : { width: DEVICES[device].width, maxWidth: "100%" }}
              />
            </div>
            {tab === "data" && <SubmissionsPanel projectId={projectId} tick={subTick} />}
            {tab === "code" && <CodeView files={files} paths={paths} current={current} onSelect={setSelected} />}
          </>
        )}
      </div>
    </div>
  );
}
