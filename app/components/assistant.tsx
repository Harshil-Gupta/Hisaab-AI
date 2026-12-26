"use client";

import { ArrowRight, ArrowUp, AudioLines, Check, ChevronDown, CircleCheck, Clock3, FileAudio, History, Mic, Paperclip, Square, Volume2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AssistantReply, Language, Plan, Workspace } from "../../lib/contracts";
import { demoCommand, formatMoney } from "../../lib/contracts";
import { reviewTarget, type OpenV3, type Handoff } from "../../lib/v3/assistant";
import { actionDetail, actionIcons, actionLabels, api, Busy, ErrorMessage, errorMessage, languageOptions } from "./ui";

const prompts = [
  { name: "Try the Sharma order", text: demoCommand },
  { name: "Show overdue invoices", text: "Show all overdue invoices." },
  { name: "Today’s collections", text: "Who should I follow up with today?" },
  { name: "Ask in Hindi", text: "इस महीने किस ग्राहक से सबसे ज़्यादा पेमेंट बाकी है?" },
];
const soundKinds: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/wav": "wav" };
const microphoneTypes = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const silence = Array.from({ length: 34 }, () => 3);

function RichText({ value }: { value: string }) {
  return <>{value.split("**").map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part)}</>;
}

function PlanCard({ plan, workspace, busy, correcting = false, onDecision, onCorrect }: {
  plan: Plan; workspace: Workspace; busy: boolean;
  correcting?: boolean; onDecision: (decision: "confirm" | "cancel") => void; onCorrect?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const sale = plan.draft.actions.find((action) => action.type === "sale");
  const advance = sale ? plan.draft.actions.reduce((sum, action) => sum + (action.type === "payment" && action.saleId === sale.id ? action.amountPaise : 0), 0) : 0;
  const active = plan.status === "proposed";
  return <div className="plan-card">
    <button type="button" className="plan-header" onClick={() => setOpen(!open)} aria-expanded={open}>
      <span className="plan-icon">{plan.status === "completed" ? <CircleCheck size={19} /> : <Clock3 size={19} />}</span>
      <span><strong>{active ? "Review proposed actions" : plan.status === "completed" ? "Execution summary" : `Plan ${plan.status}`}</strong><small>{plan.draft.actions.length} {plan.draft.actions.length === 1 ? "action" : "actions"}</small></span>
      <ChevronDown size={17} className={open ? "chevron open" : "chevron"} />
    </button>
    {open && <div className="plan-content">
      <ol className="action-list">{plan.draft.actions.map((action) => {
        const Icon = actionIcons[action.type];
        const result = plan.results.find(({ id }) => id === action.id);
        return <li key={action.id}>
          <span className="action-symbol"><Icon size={17} /></span>
          <div><strong>{actionLabels[action.type]}</strong><small>{actionDetail(action, workspace)}</small>{result && <small>{result.detail}</small>}</div>
          <span className={`pill ${result?.status === "completed" ? "green" : result?.status === "failed" ? "danger" : "neutral"}`}>{result?.status ?? (active ? "Proposed" : plan.status)}</span>
        </li>;
      })}</ol>
      {sale && advance > 0 && <div className="plan-balance"><span>Remaining on this sale</span><strong>{formatMoney(sale.amountPaise - advance)}</strong></div>}
      {active && <div className="plan-controls">
        <button className="button secondary" type="button" disabled={busy} onClick={() => onDecision("cancel")}>Cancel</button>
        {onCorrect && <button className="button secondary" type="button" disabled={busy || correcting} onClick={onCorrect}>Correct details</button>}
        <button className="button primary" type="button" disabled={busy || correcting} onClick={() => onDecision("confirm")}><Check size={16} /> Confirm actions</button>
      </div>}
    </div>}
  </div>;
}

function CollectionLink({ id, open }: { id: string; open: (filter: string) => void }) {
  const filter = /^vasooli:[\da-f-]+:(.+)$/u.exec(id)?.[1];
  if (!filter) return null;
  return <button type="button" className="text-button" onClick={() => open(filter)}>
    {filter === "drafts" ? "Review reminders in Vasooli" : "Open Vasooli"} <ArrowRight size={14} />
  </button>;
}

function RuleLink({ id, messages, open }: { id: string; messages: Workspace["messages"]; open: (instruction: string) => void }) {
  if (!id.startsWith("autopilot:")) return null;
  const request = messages.find(message => message.role === "user" && `${message.id}:review` === id);
  if (!request) return null;
  return <button type="button" className="text-button" onClick={() => open(request.text)}>
    Review in Autopilot <ArrowRight size={14} />
  </button>;
}

type IntelligenceTarget = "forecast" | "margin";

function IntelligenceLink({ id, open }: { id: string; open: (target: IntelligenceTarget) => void }) {
  const target = id.startsWith("intelligence:") ? id.split(":")[1] : null;
  if (target !== "forecast" && target !== "margin") return null;
  return <button type="button" className="text-button" onClick={() => open(target)}>
    {target === "forecast" ? "Open forecast" : "Open margin simulator"} <ArrowRight size={14} />
  </button>;
}

function ReviewLink({ link, workspace, open }: { link:Handoff;workspace:Workspace;open:OpenV3 }) {
  const target=reviewTarget(link,workspace);
  if (!target) return null;
  return <button type="button" className="text-button" onClick={()=>open(link.page,target.filter)}>
    {target.label} <ArrowRight size={14}/>
  </button>;
}

export function Assistant({ workspace, language, initialText, initialPlan, requestMic, onWorkspace, onDocuments, onCollections, onAutopilot, onIntelligence, onV3 }: {
  workspace: Workspace; language: Language; initialText: string; requestMic: boolean;
  initialPlan: string; onWorkspace: (workspace: Workspace) => void; onDocuments: () => void;
  onCollections?: (filter: string) => void;
  onAutopilot?: (instruction: string) => void;
  onIntelligence?: (target: IntelligenceTarget) => void;
  onV3?: OpenV3;
}) {
  const [input, setInput] = useState(initialText);
  const [pendingText, setPendingText] = useState("");
  const [progress, setProgress] = useState<"understanding" | "executing" | "transcribing" | "" >("");
  const [error, setError] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [detectedLanguage, setDetectedLanguage] = useState("");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState(silence);
  const [speechId, setSpeechId] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [planFocus, setPlanFocus] = useState(initialPlan);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const started = useRef(0);
  const frameId = useRef<number | undefined>(undefined);
  const wasCancelled = useRef(false);
  const startingRecording = useRef(false);
  const isActive = useRef(true);
  const audio = useRef<HTMLAudioElement | null>(null);
  const speechRequest = useRef(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const messageList = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const latest = workspace.plans.find((plan) => plan.status === "proposed");
  const busy = Boolean(progress) || recording;

  function stopPlayback() {
    speechRequest.current += 1;
    audio.current?.pause();
    audio.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeechId("");
  }

  async function play(text: string, id: string) {
    const toggleOff = speechId === id;
    stopPlayback();
    if (toggleOff) return;
    const sequence = speechRequest.current;
    setSpeechId(id);
    try {
      const reply = await api<{ audio: string; mimeType: string; source: "mock" | "sarvam" }>("/api/voice", { text, language });
      if (sequence !== speechRequest.current) return;
      const ended = () => { if (sequence === speechRequest.current) setSpeechId(""); };
      if (reply.audio) {
        const player = new Audio(`data:${reply.mimeType};base64,${reply.audio}`);
        audio.current = player;
        player.onended = ended;
        player.onerror = ended;
        await player.play();
      } else if (reply.source === "mock" && "speechSynthesis" in window) {
        const words = new SpeechSynthesisUtterance(text.replaceAll("**", ""));
        words.lang = languageOptions.find(({ value }) => value === language)?.speech ?? "en-IN";
        words.onend = ended;
        words.onerror = ended;
        window.speechSynthesis.speak(words);
      } else {
        ended();
        setError("Speech playback is unavailable on this device.");
      }
    } catch (reason) {
      if (sequence === speechRequest.current) {
        setSpeechId("");
        setError(errorMessage(reason));
      }
    }
  }

  function stopAnalyser() {
    if (frameId.current !== undefined) cancelAnimationFrame(frameId.current);
    frameId.current = undefined;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (audioContext.current) void audioContext.current.close().catch(() => undefined);
    audioContext.current = null;
  }

  async function transcribe(file?: File) {
    setError("");
    setProgress("transcribing");
    try {
      const data = new FormData();
      if (file) data.append("file", file);
      data.append("language", language);
      const result = await api<{ transcript: string; language?: string; source: "mock" | "sarvam" }>("/api/voice", file ? data : { sample: true });
      if (isActive.current) {
        setInput(result.transcript);
        setDetectedLanguage(`${result.source === "mock" ? "Demo transcript" : "Transcribed with Sarvam"}${result.language ? ` · ${result.language}` : ""}`);
        editor.current?.focus();
      }
    } catch (reason) {
      if (isActive.current) setError(errorMessage(reason));
    } finally {
      if (isActive.current) setProgress("");
    }
  }

  function stopRecording(cancel = false) {
    wasCancelled.current = cancel;
    if (recorder.current?.state === "recording") recorder.current.stop();
    else stopAnalyser();
    setRecording(false);
    setLevels(silence);
  }

  async function record() {
    if (busy || startingRecording.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Microphone recording is unavailable here. You can upload a voice note or type instead.");
      return;
    }
    stopPlayback();
    setError("");
    setDetectedLanguage("");
    startingRecording.current = true;
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isActive.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const mimeType = microphoneTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const current = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      const parts: Blob[] = [];
      recorder.current = current;
      wasCancelled.current = false;
      current.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
      current.onstop = () => {
        stopAnalyser();
        recorder.current = null;
        if (!wasCancelled.current && parts.length && isActive.current) {
          const type = current.mimeType.split(";")[0];
          void transcribe(new File(parts, `recording.${soundKinds[type] ?? "webm"}`, { type }));
        }
      };
      current.onerror = () => {
        stopRecording(true);
        setError("The recorder stopped unexpectedly. Please try again.");
      };
      current.start();
      started.current = 0;
      setRecording(true);
      setSeconds(0);
      let analyser: AnalyserNode | undefined;
      const samples = new Uint8Array(1024);
      try {
        const context = new AudioContext();
        audioContext.current = context;
        analyser = context.createAnalyser();
        analyser.fftSize = samples.length;
        context.createMediaStreamSource(media).connect(analyser);
      } catch {
        // Recording can still proceed if real-time analysis is unavailable.
      }
      let lastDraw = 0;
      const draw = (now: number) => {
        if (!started.current) started.current = now;
        const elapsed = (now - started.current) / 1_000;
        if (elapsed >= 25) { stopRecording(); return; }
        if (now - lastDraw > 75) {
          lastDraw = now;
          setSeconds(Math.floor(elapsed));
          if (analyser) {
            analyser.getByteTimeDomainData(samples);
            const peak = samples.reduce((maximum, value) => Math.max(maximum, Math.abs(value - 128)), 0);
            setLevels((previous) => [...previous.slice(1), Math.min(30, 3 + peak * 0.65)]);
          }
        }
        frameId.current = requestAnimationFrame(draw);
      };
      frameId.current = requestAnimationFrame(draw);
    } catch (reason) {
      stopAnalyser();
      const denied = reason instanceof DOMException && reason.name === "NotAllowedError";
      setError(denied ? "Microphone access was declined. You can upload a voice note or type instead." : "Could not start recording. Check that your microphone is available.");
    } finally {
      startingRecording.current = false;
    }
  }

  useEffect(() => {
    isActive.current = true;
    return () => {
      isActive.current = false;
      wasCancelled.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stopAnalyser();
      speechRequest.current += 1;
      audio.current?.pause();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  useEffect(() => {
    const list = messageList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [workspace.messages.length, showHistory]);

  useEffect(() => {
    const handoff = requestMic ? window.setTimeout(() => void record(), 0) : undefined;
    return () => window.clearTimeout(handoff);
    // The microphone handoff is intentionally attempted once per assistant visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function ask(event: FormEvent) {
    event.preventDefault();
    const instruction = input.trim();
    if (!instruction || busy) return;
    const text = correcting && /^(?:₹\s*)?[\d\p{Nd}]/u.test(instruction) ? `Change the amount to ${instruction}` : instruction;
    setInput("");
    setPendingText(text);
    setProgress("understanding");
    setError("");
    setDetectedLanguage("");
    try {
      const result = await api<AssistantReply>("/api/assistant", { text, language, contextId: workspace.messages.at(-1)?.id ?? "" });
      onWorkspace(result.workspace);
      setPlanFocus(result.plan?.id ?? "");
      if (result.plan) setCorrecting(false);
      if (speakReplies) void play(result.text, "latest-reply");
    } catch (reason) {
      setError(errorMessage(reason));
      setInput(instruction);
    } finally {
      setPendingText("");
      setProgress("");
    }
  }

  async function decide(planId: string, decision: "confirm" | "cancel") {
    setProgress("executing");
    setError("");
    try {
      const result = await api<AssistantReply>("/api/assistant/confirm", { planId, decision, language });
      onWorkspace(result.workspace);
      setPlanFocus(result.plan?.id ?? "");
      setCorrecting(false);
      if (speakReplies && decision === "confirm") void play(result.text, "latest-reply");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setProgress("");
    }
  }

  const newestMessage = workspace.messages.at(-1);
  const messages = showHistory ? workspace.messages : workspace.messages.slice(-8);
  const completedPlan = [...workspace.plans].find((plan) => plan.status !== "proposed" && newestMessage?.planId === plan.id);
  const shownPlan = workspace.plans.find(({ id }) => id === planFocus) ?? latest ?? completedPlan;
  const correctPlan = () => { setCorrecting(true); editor.current?.focus(); };
  const sample = workspace.profile.demo && <details className="sample-audio"><summary>Synthetic English recording</summary><audio controls preload="none" src="/samples/sharma-order.wav" /><button className="text-button" type="button" disabled={busy} onClick={() => void transcribe()}>Use sample transcript</button></details>;
  return <div className="assistant-page">
    <div className="page-head assistant-heading"><div><h1>Ask Hisaab</h1><p>Speak or type in the language you use for business.</p></div>
      <div className="heading-actions">
        <label className="switch-label"><input type="checkbox" checked={speakReplies} onChange={(event) => setSpeakReplies(event.target.checked)} /><Volume2 size={15} /> Speak replies</label>
        <button type="button" className="button secondary" onClick={() => setShowHistory(!showHistory)}><History size={16} /> {showHistory ? "Recent only" : "History"}</button>
      </div>
    </div>
    <div className="assistant-thread panel">
      {messages.length === 0 ? <div className="assistant-welcome">
        <div className="assistant-orb"><AudioLines size={33} strokeWidth={1.7} /></div>
        <h2>What do you need to get done?</h2>
        <p>Tell Hisaab about a sale, a payment, or a follow-up.</p>
        <div className="prompt-list">{prompts.map(({ name, text }) => <button type="button" key={name} className="button secondary" onClick={() => { setInput(text); editor.current?.focus(); }}>{name}</button>)}
          {workspace.v3?.assistant && workspace.v3.orders && <button className="button secondary" type="button" onClick={()=>{
            setInput(workspace.profile.demo ? "Sharma ji ke liye 200 gift hampers ka quotation banao, ₹400 per piece." : "Prepare a quote");
            editor.current?.focus();
          }}>Prepare a quote</button>}
        </div>
        {sample}
      </div> : <div className="messages" ref={messageList} aria-label="Conversation">
        {messages.map((message) => <div key={message.id} className={`message ${message.role}`}>
          {message.role === "assistant" && <span className="message-icon"><AudioLines size={17} /></span>}
          <div className="message-content"><span className="message-author">{message.role === "assistant" ? "Hisaab" : "You"}</span><p><RichText value={message.text} /></p>
            {message.role === "assistant" && onCollections && <CollectionLink id={message.id} open={onCollections} />}
            {message.role === "assistant" && onAutopilot && <RuleLink id={message.id} messages={workspace.messages} open={onAutopilot} />}
            {message.role === "assistant" && onIntelligence && <IntelligenceLink id={message.id} open={onIntelligence} />}
            {message.role === "assistant" && message.handoff && onV3 && <ReviewLink link={message.handoff} workspace={workspace} open={onV3}/>}
            {message.role === "assistant" && <button className="icon-button reply-speak" type="button" aria-label={speechId === message.id ? "Stop reply" : "Play reply"} onClick={() => void play(message.text, message.id)}>{speechId === message.id ? <Square size={13} /> : <Volume2 size={15} />}</button>}
          </div>
        </div>)}
      </div>}
      {pendingText && <div className="message user pending-message"><div className="message-content"><span className="message-author">You</span><p>{pendingText}</p></div></div>}
      {shownPlan && <PlanCard key={shownPlan.id} plan={shownPlan} workspace={workspace} busy={busy} correcting={correcting && latest?.id === shownPlan.id} onDecision={(decision) => void decide(shownPlan.id, decision)} onCorrect={latest?.id === shownPlan.id ? correctPlan : undefined} />}
      {showHistory && workspace.plans.filter(({ id }) => id !== shownPlan?.id).length > 0 && <details className="execution-history"><summary>Execution history</summary>{workspace.plans.filter(({ id }) => id !== shownPlan?.id).map((plan) => <PlanCard key={plan.id} plan={plan} workspace={workspace} busy={busy} correcting={correcting && latest?.id === plan.id} onDecision={(decision) => void decide(plan.id, decision)} onCorrect={latest?.id === plan.id ? correctPlan : undefined} />)}</details>}
      <div className="assistant-compose">
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {progress && <Busy>{progress === "transcribing" ? "Transcribing the recording…" : progress === "understanding" ? "Understanding your request…" : "Updating your action plan…"}</Busy>}
        {recording && <div className="recording-status" role="status"><span className="recording-dot" /><strong>Listening</strong><div className="waveform" aria-hidden="true">{levels.map((level, index) => <i key={index} style={{ height: level }} />)}</div><span>0:{String(seconds).padStart(2, "0")} / 0:25</span><button className="button secondary" onClick={() => stopRecording(true)} type="button"><X size={15} /> Cancel</button><button className="button primary" onClick={() => stopRecording()} type="button"><Square size={13} /> Stop</button></div>}
        {correcting && <p className="compose-hint">Tell Hisaab what to change before confirming.</p>}
        {detectedLanguage && <p className="compose-hint">{detectedLanguage}. Review the text before sending.</p>}
        <form onSubmit={ask} className="compose-box">
          <textarea ref={editor} rows={2} value={input} maxLength={2000} onChange={(event) => setInput(event.target.value)} aria-label="Message Hisaab" placeholder={correcting ? "For example: change the sale amount to ₹15,000" : "Ask about your business or tell Hisaab what to record…"} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
          <div className="compose-actions">
            <input type="file" accept="audio/*,.webm,.mp4,.m4a,.wav,.ogg,.flac" ref={upload} hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void transcribe(file); event.target.value = ""; }} />
            <button type="button" className="icon-button" aria-label="Upload voice note" title="Upload voice note" disabled={busy} onClick={() => upload.current?.click()}><FileAudio size={19} /></button>
            <button type="button" className="icon-button" aria-label="Open document upload" title="Open document upload" disabled={busy} onClick={onDocuments}><Paperclip size={19} /></button>
            <span className="compose-spacer" />
            <button type="button" className="icon-button mic-button" aria-label="Record voice" title="Record voice" disabled={busy} onClick={() => void record()}><Mic size={19} /></button>
            <button type="submit" className="icon-button send-button" aria-label="Send message" disabled={busy || !input.trim()}><ArrowUp size={21} /></button>
          </div>
        </form>
        <div className="compose-foot">{workspace.mode === "sarvam" ? "Connected to Sarvam AI" : "Demo responses · simulated assistant"}<span>Financial changes require confirmation</span></div>
        {messages.length > 0 && sample}
      </div>
    </div>
  </div>;
}
